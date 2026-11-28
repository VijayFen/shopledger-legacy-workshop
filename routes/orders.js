var express = require('express');
var store = require('../lib/store');
var inventory = require('../lib/inventory');
var tax = require('../lib/tax');
var pricing = require('../lib/pricing');
var coupons = require('../lib/coupons');
var orders = require('../lib/orders');
var ledger = require('../lib/ledger');
var returns = require('../lib/returns');

function expose(status, message) {
  var err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

var router = express.Router();

router.get('/orders', function (req, res) {
  var db = store.read();
  var filters = {
    status: req.query.status || 'all',
    search: req.query.search || '',
    from: req.query.from || '',
    to: req.query.to || ''
  };
  res.json(orders.list(db, filters));
});

router.get('/orders/:id', function (req, res) {
  var db = store.read();
  var o = orders.get(db, req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  res.json(o);
});

router.post('/orders', function (req, res, next) {
  try {
  var orderOut = store.commit(function (db) {
  var body = req.body || {};
  var items = [];

  if (!body.items || !body.items.length) {
    throw expose(400, 'Pick at least one item to place an order');
  }

  for (var i = 0; i < body.items.length; i++) {
    var p = inventory.find(db.products, body.items[i].id);
    if (!p) {
      throw expose(400, 'Unknown product ID ' + body.items[i].id);
    }
    if (!/^\d+$/.test(String(body.items[i].qty)) || Number(body.items[i].qty) < 1 || Number(body.items[i].qty) > 10000) {
      throw expose(400, 'Quantity for ' + p.name + ' must be a whole number from 1 to 10000');
    }
    var q = Number(body.items[i].qty);

    items.push({
      id: p.id,
      sku: p.sku,
      name: p.name,
      hsn: p.hsn,
      gstRate: tax.getSlabPercent(p),
      price: p.price,
      qty: q
    });
  }

  var stock = inventory.check(db.products, items);
  if (!stock.ok) {
    throw expose(409, stock.msg);
  }

  var sub = pricing.subtotal(items);
  var rawCoupon = coupons.normalizeCode(body.coupon);
  if (rawCoupon) {
    var checkCoupon = coupons.validate(rawCoupon, sub, db.coupons);
    if (!checkCoupon.valid) {
      throw expose(400, checkCoupon.error);
    }
  }

  var totals = pricing.computeTotals(items, rawCoupon, { book: db.coupons });
  var paymentMode = String(body.paymentMode || 'cash').toLowerCase();
  if (paymentMode !== 'cash' && paymentMode !== 'upi' && paymentMode !== 'khata') {
    throw expose(400, 'Payment mode must be cash, upi, or khata');
  }
  var status = body.status || 'completed';
  if (status !== 'completed' && status !== 'pending') {
    throw expose(400, 'Status must be completed or pending');
  }
  var customerName = String(body.customer || '').trim() || 'Walk-in';
  if (customerName.length > 80) customerName = customerName.slice(0, 80);
  var customerId = body.customerId ? Number(body.customerId) : null;
  var customerPhone = '';
  var customerGstin = '';

  if (customerId) {
    var custObj = ledger.findCustomer(db, customerId);
    if (!custObj) {
      throw expose(400, 'Selected customer account was not found');
    }
    customerName = custObj.name;
    customerPhone = custObj.phone || '';
    customerGstin = custObj.gstin || '';
  }

  if (paymentMode === 'khata') {
    if (!customerId) {
      throw expose(400, 'Select a registered Khata customer account for credit billing');
    }
    var khataRes = ledger.chargeOrderToKhata(db, customerId, totals.total);
    if (!khataRes.ok) {
      throw expose(409, khataRes.error);
    }
  }

  inventory.reserve(db.products, items);

  var order = orders.add(db, {
    customer: customerName,
    customerId: customerId,
    customerPhone: customerPhone,
    customerGstin: customerGstin,
    paymentMode: paymentMode,
    status: status,
    items: items,
    coupon: rawCoupon,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  });

  store.appendAudit(db, 'ORDER_CREATED', 'Order #' + order.id + ' (' + customerName + ') ₹' + order.total.toFixed(2));
  if (!db.printQueue) db.printQueue = [];
  db.printQueue.unshift({ orderId: order.id, queuedAt: new Date().toISOString(), printed: false });
  if (db.printQueue.length > 100) db.printQueue.length = 100;
  return order;
  });
  res.status(201).json(orderOut);
  } catch (err) { next(err); }
});

router.post('/orders/:id/cancel', function (req, res, next) {
  try {
    var order = store.commit(function (db) {
      var reason = (req.body && req.body.reason) ? String(req.body.reason).slice(0, 200) : 'Cancelled from order desk';
      var result = orders.cancel(db, req.params.id, reason);
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'ORDER_CANCELLED', 'Order #' + result.order.id + ' cancelled');
      return result.order;
    });
    res.json(order);
  } catch (err) { next(err); }
});

router.post('/orders/:id/return', function (req, res, next) {
  try {
    var out = store.commit(function (db) {
      var result = returns.record(db, req.params.id, req.body || {});
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'ORDER_RETURN', 'Return #' + result.returnNote.id + ' on order #' + result.order.id + ' ₹' + result.returnNote.total.toFixed(2));
      return result;
    });
    res.status(201).json(out);
  } catch (err) { next(err); }
});

router.get('/print-queue', function (req, res) {
  var queue = store.read().printQueue || [];
  res.json(queue.filter(function (job) { return !job.printed; }).slice(0, 30));
});

router.post('/print-queue/:orderId/printed', function (req, res, next) {
  try {
    var job = store.commit(function (db) {
      var found = null;
      (db.printQueue || []).forEach(function (entry) {
        if (entry.orderId == req.params.orderId && !entry.printed) found = entry;
      });
      if (!found) throw expose(404, 'That bill is not waiting to print');
      found.printed = true;
      found.printedAt = new Date().toISOString();
      return found;
    });
    res.json(job);
  } catch (err) { next(err); }
});

router.post('/orders/:id/edit', function (req, res, next) {
  try {
    var order = store.commit(function (db) {
      var existing = orders.get(db, req.params.id);
      if (!existing) throw expose(404, 'Order not found');
      if (existing.status !== 'pending') {
        throw expose(400, 'Only a pending bill can be edited. Completed bills use Return.');
      }
      var body = req.body || {};
      if (!body.items || !body.items.length) throw expose(400, 'A bill needs at least one item');
      inventory.release(db.products, (existing.items || []).map(function (it) {
        return { id: it.id, qty: Number(it.qty || 0) - Number(it.returnedQty || 0) };
      }));
      if (existing.paymentMode === 'khata' && existing.customerId) {
        ledger.reverseOrderDebit(db, existing.customerId, Math.max(0, Number(existing.total || 0) - Number(existing.returnedTotal || 0)));
      }
      var items = [];
      for (var i = 0; i < body.items.length; i++) {
        var p = inventory.find(db.products, body.items[i].id);
        if (!p) throw expose(400, 'Unknown product ID ' + body.items[i].id);
        if (!/^\d+$/.test(String(body.items[i].qty)) || Number(body.items[i].qty) < 1) {
          throw expose(400, 'Quantity for ' + p.name + ' must be a whole number');
        }
        items.push({
          id: p.id,
          sku: p.sku,
          name: p.name,
          hsn: p.hsn,
          gstRate: tax.getSlabPercent(p),
          price: p.price,
          qty: Number(body.items[i].qty)
        });
      }
      var stock = inventory.check(db.products, items);
      if (!stock.ok) throw expose(409, stock.msg);
      var rawCoupon = coupons.normalizeCode(body.coupon != null ? body.coupon : existing.coupon);
      var sub = pricing.subtotal(items);
      if (rawCoupon) {
        var checkCoupon = coupons.validate(rawCoupon, sub, db.coupons);
        if (!checkCoupon.valid) throw expose(400, checkCoupon.error);
      }
      var totals = pricing.computeTotals(items, rawCoupon, { book: db.coupons });
      if (existing.paymentMode === 'khata') {
        var khataRes = ledger.chargeOrderToKhata(db, existing.customerId, totals.total);
        if (!khataRes.ok) throw expose(409, khataRes.error);
      }
      inventory.reserve(db.products, items);
      existing.items = items;
      existing.coupon = rawCoupon;
      existing.subtotal = totals.subtotal;
      existing.discount = totals.discount;
      existing.tax = totals.tax;
      existing.total = totals.total;
      existing.returnedQty = 0;
      store.appendAudit(db, 'ORDER_EDITED', 'Pending order #' + existing.id + ' revised to ₹' + totals.total.toFixed(2));
      return existing;
    });
    res.json(order);
  } catch (err) { next(err); }
});

module.exports = router;
