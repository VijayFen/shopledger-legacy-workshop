var fs = require('fs');
var os = require('os');
var path = require('path');
var test = require('node:test');
var assert = require('node:assert/strict');

var dbPath = path.join(os.tmpdir(), 'shopledger-sql-' + process.pid + '.sqlite');
try { fs.unlinkSync(dbPath); } catch (err) {}
process.env.SHOPLEDGER_DB = dbPath;

var store = require('../lib/store');

test('sqlite keeps the ledger and a separate audit history', function () {
  var saved = store.commit(function (db) {
    db.products.push({ id: 1, sku: 'SQL', name: 'Probe', stock: 1 });
    db.orders.push({
      id: 1001,
      customerId: null,
      status: 'completed',
      items: [{ id: 1, sku: 'SQL', name: 'Probe', qty: 1, price: 10 }]
    });
    store.appendAudit(db, 'PROBE', 'round trip');
    return db.products.length;
  });
  assert.equal(saved, 1);
  var again = store.read();
  assert.equal(again.products[0].sku, 'SQL');
  assert.equal(again.orders[0].items[0].sku, 'SQL');
  var report = store.storageReport();
  assert.equal(report.engine, 'sqlite');
  assert.equal(report.columnar, true);
  assert.equal(report.products, 1);
  assert.equal(report.orderItems, 1);
  var history = store.auditHistory(10);
  assert.equal(history.length, 1);
  assert.equal(history[0].action, 'PROBE');
  store.close();
  fs.unlinkSync(dbPath);
});
