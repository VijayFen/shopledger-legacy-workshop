var express = require('express');
var store = require('../lib/store');
var auth = require('../lib/auth');
var shop = require('../lib/shop');
var coupons = require('../lib/coupons');
var purchases = require('../lib/purchases');
var drawer = require('../lib/drawer');
var payables = require('../lib/payables');

function expose(status, message) {
  var err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

var router = express.Router();

router.get('/shop', function (req, res) {
  var db = store.read();
  res.json({
    shop: shop.view(db),
    coupons: coupons.listAll(db.coupons),
    drawer: drawer.preview(db)
  });
});

router.post('/shop', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      auth.requireOwner(db, req);
      var result = shop.save(db, req.body || {});
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'SHOP_UPDATED', result.shop.name + ' GSTIN ' + result.shop.gstin);
      return result.shop;
    });
    res.json(saved);
  } catch (err) { next(err); }
});

router.post('/coupons', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      auth.requireOwner(db, req);
      var result = coupons.upsert(db, req.body || {});
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'COUPON_SAVED', result.coupon.code + (result.coupon.active ? ' active' : ' inactive'));
      return result.coupon;
    });
    res.status(201).json(saved);
  } catch (err) { next(err); }
});

router.get('/purchases', function (req, res) {
  res.json((store.read().purchases || []).slice(0, 40));
});

router.post('/purchases', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      var result = purchases.add(db, req.body || {});
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'PURCHASE_RECEIVED', result.purchase.supplier + ' ₹' + result.purchase.total.toFixed(2));
      return result.purchase;
    });
    res.status(201).json(saved);
  } catch (err) { next(err); }
});

router.post('/drawer/close', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      var result = drawer.close(db, req.body || {});
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'DRAWER_CLOSED', 'Counted ₹' + result.close.counted.toFixed(2) + ' variance ₹' + result.close.variance.toFixed(2));
      return result.close;
    });
    res.status(201).json(saved);
  } catch (err) { next(err); }
});

router.get('/payables', function (req, res) {
  res.json(payables.view(store.read()));
});

router.post('/shop/logo', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      auth.requireOwner(db, req);
      var images = require('../lib/images');
      var body = req.body || {};
      var prepared = images.prepare(body.dataBase64, body.mime);
      if (!prepared.ok) throw expose(400, prepared.error);
      if (!db.shop) db.shop = {};
      db.shop.logoBase64 = prepared.base64;
      db.shop.logoMime = prepared.mime;
      return { hasLogo: true };
    });
    res.json(saved);
  } catch (err) { next(err); }
});

router.post('/supplier-payments', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      var result = payables.pay(db, req.body || {});
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'SUPPLIER_PAID', result.payment.supplier + ' ₹' + result.payment.amount.toFixed(2));
      return result.payment;
    });
    res.status(201).json(saved);
  } catch (err) { next(err); }
});

router.post('/bank-lines', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      var result = payables.importStatement(db, (req.body || {}).csv || '');
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'BANK_IMPORTED', result.lines.length + ' statement lines');
      return result.lines;
    });
    res.status(201).json(saved);
  } catch (err) { next(err); }
});

router.post('/bank-lines/match', function (req, res, next) {
  try {
    var saved = store.commit(function (db) {
      var result = payables.match(db);
      store.appendAudit(db, 'BANK_MATCHED', result.matched + ' lines matched');
      return result;
    });
    res.json(saved);
  } catch (err) { next(err); }
});

module.exports = router;
