var express = require('express');
var crypto = require('crypto');
var config = require('../config');
var store = require('../lib/store');
var reports = require('../lib/reports');
var shop = require('../lib/shop');
var pricing = require('../lib/pricing');
var coupons = require('../lib/coupons');

var router = express.Router();

router.get('/reports/dashboard', function (req, res) {
  var db = store.read();
  res.json({
    shop: shop.view(db),
    summary: reports.getDashboardSummary(db),
    recentAudit: (db.auditLog || []).slice(0, 12)
  });
});

router.get('/reports/gst-reconciliation', function (req, res) {
  var db = store.read();
  res.json(reports.getGstReconciliation(db));
});

// Cart live preview calculation for the POS drawer
router.post('/pricing/preview', function (req, res) {
  var db = store.read();
  var body = req.body || {};
  var rawItems = body.items || [];
  var resolved = [];

  for (var i = 0; i < rawItems.length; i++) {
    var p = null;
    for (var j = 0; j < db.products.length; j++) {
      if (db.products[j].id == rawItems[i].id) {
        p = db.products[j];
        break;
      }
    }
    if (p && rawItems[i].qty > 0) {
      resolved.push({
        id: p.id,
        name: p.name,
        hsn: p.hsn,
        price: p.price,
        qty: Number(rawItems[i].qty)
      });
    }
  }

  var sub = pricing.subtotal(resolved);
  var code = coupons.normalizeCode(body.coupon);
  var couponStatus = coupons.validate(code, sub, db.coupons);
  var totals = pricing.computeTotals(resolved, couponStatus.valid ? code : '', { book: db.coupons });

  res.json({
    totals: totals,
    couponStatus: couponStatus
  });
});

router.get('/reports/audit', function (req, res) {
  res.json(store.auditHistory(200));
});

router.get('/reports/gst-summary', function (req, res) {
  var db = store.read();
  var outputTax = 0;
  var outputTaxable = 0;
  (db.orders || []).forEach(function (o) {
    if (o.status === 'cancelled') return;
    outputTax += Math.max(0, Number(o.tax || 0) - Number(o.returnedTax || 0));
    outputTaxable += Math.max(0, Number(o.subtotal || 0) - Number(o.discount || 0));
  });
  var inputTax = 0;
  var inputTaxable = 0;
  (db.purchases || []).forEach(function (p) {
    inputTax += Number(p.inputTax || 0);
    inputTaxable += Number(p.taxable || 0);
  });
  function round2(n) { return Math.round((n + 1e-9) * 100) / 100; }
  res.json({
    outputTax: round2(outputTax),
    outputTaxable: round2(outputTaxable),
    inputTax: round2(inputTax),
    inputTaxable: round2(inputTaxable),
    netPayable: round2(outputTax - inputTax)
  });
});

router.get('/reports/gstr1.csv', function (req, res) {
  var db = store.read();
  var lines = ['Invoice,Date,Customer,GSTIN,Supply,Taxable,CGST,SGST,Total'];
  (db.orders || []).forEach(function (o) {
    if (o.status === 'cancelled' || o.status === 'returned') return;
    var taxable = Math.max(0, Number(o.subtotal || 0) - Number(o.discount || 0));
    var tax = Math.max(0, Number(o.tax || 0) - Number(o.returnedTax || 0));
    var total = Math.max(0, Number(o.total || 0) - Number(o.returnedTotal || 0));
    var half = Math.round(tax * 50) / 100;
    var cells = [
      'INV-' + o.id,
      o.date,
      o.customer || 'Walk-in',
      o.customerGstin || '',
      o.customerGstin ? 'B2B' : 'B2C',
      taxable.toFixed(2),
      half.toFixed(2),
      (Math.round((tax - half) * 100) / 100).toFixed(2),
      total.toFixed(2)
    ];
    lines.push(cells.map(function (cell) {
      var s = String(cell);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(','));
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.send(lines.join('\n'));
});

router.get('/reports/gstr1.json', function (req, res) {
  var gstr = require('../lib/gstr');
  var built = gstr.build(store.read(), req.query.fp || '');
  if (!built.ok) return res.status(409).json({ error: built.error });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="gstr1-' + (built.payload.fp || 'all') + '.json"');
  res.send(JSON.stringify(built.payload, null, 2));
});

router.get('/admin/export', function (req, res) {
  var expected = process.env.ADMIN_KEY || '';
  var given = String(req.query.key || '');
  var left = Buffer.from(given);
  var right = Buffer.from(expected);
  var match = expected && left.length === right.length && crypto.timingSafeEqual(left, right);
  if (!match) return res.sendStatus(404);
  try { require('../lib/auth').requireOwner(store.read(), req); } catch (err) { return res.sendStatus(404); }
  res.json(store.read());
});

module.exports = router;
