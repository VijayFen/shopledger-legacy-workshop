var express = require('express');
var store = require('../lib/store');
var ledger = require('../lib/ledger');

function expose(status, message) {
  var err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

var router = express.Router();

router.post('/customers', function (req, res, next) {
  try {
    var customer = store.commit(function (db) {
      var result = ledger.addCustomer(db, req.body || {});
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'CUSTOMER_CREATED', result.customer.name + ' (' + result.customer.type + ')');
      return result.customer;
    });
    res.status(201).json(customer);
  } catch (err) { next(err); }
});

router.get('/customers', function (req, res) {
  var db = store.read();
  res.json({
    customers: ledger.listCustomers(db),
    settlements: (db.settlements || []).slice(0, 25)
  });
});

router.post('/customers/:id/settle', function (req, res, next) {
  try {
    var out = store.commit(function (db) {
      var body = req.body || {};
      var result = ledger.recordSettlement(db, req.params.id, body.amount, body.mode || 'upi', body.note || '');
      if (!result.ok) throw expose(400, result.error);
      store.appendAudit(db, 'KHATA_SETTLEMENT', result.customer.name + ' settled ₹' + result.settlement.amount + ' via ' + String(result.settlement.mode || 'upi').toUpperCase());
      return result;
    });
    res.status(201).json(out);
  } catch (err) { next(err); }
});

module.exports = router;
