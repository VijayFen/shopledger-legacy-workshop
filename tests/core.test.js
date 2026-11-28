var fs = require('fs');
var os = require('os');
var path = require('path');
var http = require('http');
var test = require('node:test');
var assert = require('node:assert/strict');

var tmpDb = path.join(os.tmpdir(), 'shopledger-test-' + process.pid + '.json');
process.env.SHOPLEDGER_DB = tmpDb;
process.env.ADMIN_KEY = 'test-admin-key';

var seedPath = path.join(__dirname, '..', 'data', 'db.json');
var seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));

function reseed() {
  fs.writeFileSync(tmpDb, JSON.stringify(seed));
}

reseed();

var invoice = require('../lib/invoice');
var ordersLib = require('../lib/orders');
var ledger = require('../lib/ledger');
var store = require('../lib/store');
var app = require('../server');

function listen() {
  return new Promise(function (resolve) {
    var server = app.listen(0, '127.0.0.1', function () {
      resolve(server);
    });
  });
}

var sessionCookie = '';

function request(server, method, urlPath, body, opts) {
  return new Promise(function (resolve, reject) {
    var data = body == null ? null : JSON.stringify(body);
    var headers = {};
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
    }
    if (!(opts && opts.anon) && sessionCookie) headers.Cookie = sessionCookie;
    var req = http.request({
      hostname: '127.0.0.1',
      port: server.address().port,
      path: urlPath,
      method: method,
      headers: headers
    }, function (res) {
      var chunks = [];
      res.on('data', function (chunk) { chunks.push(chunk); });
      res.on('end', function () {
        var text = Buffer.concat(chunks).toString('utf8');
        var setCookie = res.headers['set-cookie'];
        if (setCookie && setCookie[0] && setCookie[0].indexOf('sl_session=') === 0) {
          sessionCookie = setCookie[0].split(';')[0];
        }
        var parsed = null;
        if (text.indexOf('%PDF') === 0) parsed = text;
        else {
          try { parsed = text ? JSON.parse(text) : null; } catch (e) { parsed = { raw: text }; }
        }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('seed invoices match the order ledger', function () {
  seed.orders.forEach(function (order) {
    var fig = invoice.computeInvoiceFigures(order);
    assert.ok(Math.abs(fig.total - order.total) < 0.01, 'order ' + order.id + ' total');
    assert.ok(Math.abs(fig.tax - order.tax) < 0.01, 'order ' + order.id + ' tax');
    assert.ok(Math.abs(fig.discount - order.discount) < 0.01, 'order ' + order.id + ' discount');
  });
});

test('order dates sort and filter chronologically', function () {
  reseed();
  var db = store.read();
  var newest = ordersLib.list(db, {});
  assert.equal(newest[0].id, 1008);
  assert.equal(newest[newest.length - 1].id, 1001);

  var march = ordersLib.list(db, { from: '2022-03-01', to: '2022-03-31' });
  var ids = march.map(function (o) { return o.id; });
  assert.deepEqual(ids, [1008, 1007]);
});

test('settlement amounts are numbers, not concatenated strings', function () {
  reseed();
  var db = store.read();
  var bad = ledger.recordSettlement(db, 3, 'abc', 'upi', '');
  assert.equal(bad.ok, false);

  var good = ledger.recordSettlement(db, 3, '250.5', 'cash', 'counter');
  assert.equal(good.ok, true);
  assert.equal(good.customer.totalSettled, 250.5);
  assert.equal(good.customer.balance, -250.5);
});

async function signIn(server) {
  sessionCookie = '';
  var setup = await request(server, 'POST', '/api/auth/setup', { pin: '2468' });
  assert.equal(setup.status, 201);
  var login = await request(server, 'POST', '/api/auth/login', { pin: '2468' });
  assert.equal(login.status, 200);
}

test('the counter rejects anonymous changes', async function () {
  reseed();
  var server = await listen();
  try {
    var blocked = await request(server, 'GET', '/api/orders', null, { anon: true });
    assert.equal(blocked.status, 401);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('counter can sell the last unit, cancel it, and reject oversell', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var before = store.read().products.filter(function (p) { return p.id === 6; })[0];
    assert.equal(before.stock, 1);

    var tooMany = await request(server, 'POST', '/api/orders', {
      items: [{ id: 6, qty: 2 }],
      paymentMode: 'cash'
    });
    assert.equal(tooMany.status, 409);

    var sold = await request(server, 'POST', '/api/orders', {
      items: [{ id: 6, qty: 1 }],
      paymentMode: 'cash'
    });
    assert.equal(sold.status, 201);
    var afterSale = store.read().products.filter(function (p) { return p.id === 6; })[0];
    assert.equal(afterSale.stock, 0);

    var cancelled = await request(server, 'POST', '/api/orders/' + sold.body.id + '/cancel', {
      reason: 'test'
    });
    assert.equal(cancelled.status, 200);
    var restored = store.read().products.filter(function (p) { return p.id === 6; })[0];
    assert.equal(restored.stock, 1);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('khata cancel reverses the customer debit', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var before = ledger.findCustomer(store.read(), 3);
    var billed = before.totalBilled;
    var placed = await request(server, 'POST', '/api/orders', {
      items: [{ id: 3, qty: 1 }],
      customerId: 3,
      paymentMode: 'khata'
    });
    assert.equal(placed.status, 201);
    var charged = ledger.findCustomer(store.read(), 3);
    assert.ok(charged.totalBilled > billed);

    var cancelled = await request(server, 'POST', '/api/orders/' + placed.body.id + '/cancel', {});
    assert.equal(cancelled.status, 200);
    var reversed = ledger.findCustomer(store.read(), 3);
    assert.equal(reversed.totalBilled, billed);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('catalog, stock, and customers can be extended', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var created = await request(server, 'POST', '/api/products', {
      sku: 'TST-001',
      name: 'Test Jaggery Cubes',
      category: 'Staples & Grains',
      unit: 'box',
      hsn: '1701',
      price: 40,
      stock: 5,
      reorderLevel: 2
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.gstPercent, 5);

    var adjusted = await request(server, 'POST', '/api/products/' + created.body.id + '/adjust', {
      stockDelta: 4,
      reserved: 3
    });
    assert.equal(adjusted.status, 200);
    assert.equal(adjusted.body.stock, 9);
    assert.equal(adjusted.body.sellable, 6);

    var customer = await request(server, 'POST', '/api/customers', {
      name: 'Test Stores',
      phone: '98000 00000',
      type: 'Wholesale',
      gstin: '27ABCDE1234F1Z5',
      creditLimit: 8000,
      openingBalance: 100
    });
    assert.equal(customer.status, 201);
    assert.equal(customer.body.balance, 100);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('a partial return restocks units and a purchase can be saved beside it', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var before = store.read().products.filter(function (p) { return p.id === 3; })[0].stock;
    var sold = await request(server, 'POST', '/api/orders', {
      items: [{ id: 3, qty: 2 }],
      paymentMode: 'cash'
    });
    assert.equal(sold.status, 201);
    var returned = await request(server, 'POST', '/api/orders/' + sold.body.id + '/return', {
      items: [{ id: 3, qty: 1 }]
    });
    assert.equal(returned.status, 201);
    var after = store.read().products.filter(function (p) { return p.id === 3; })[0].stock;
    assert.equal(after, before - 1);

    var purchase = await request(server, 'POST', '/api/purchases', {
      supplier: 'Test Mill',
      items: [{ id: 3, qty: 4, cost: 20 }]
    });
    assert.equal(purchase.status, 201);
    var received = store.read().products.filter(function (p) { return p.id === 3; })[0].stock;
    assert.equal(received, after + 4);

    var pdf = await request(server, 'GET', '/orders/' + sold.body.id + '/invoice.pdf');
    assert.equal(pdf.status, 200);
    assert.equal(String(pdf.body).indexOf('%PDF'), 0);

    var coupon = await request(server, 'POST', '/api/coupons', {
      code: 'TEST5',
      type: 'percent',
      value: 5,
      minOrder: 0,
      description: 'test'
    });
    assert.equal(coupon.status, 201);

    var closed = await request(server, 'POST', '/api/drawer/close', { counted: 1000, note: 'evening' });
    assert.equal(closed.status, 201);
    assert.equal(typeof closed.body.variance, 'number');
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('owner can add a cashier, reset a PIN, and a cashier cannot change the shop', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var added = await request(server, 'POST', '/api/auth/users', {
      name: 'Meera',
      role: 'cashier',
      pin: '1357'
    });
    assert.equal(added.status, 201);
    assert.equal(added.body.role, 'cashier');

    var ownerCookie = sessionCookie;
    sessionCookie = '';
    var cashierLogin = await request(server, 'POST', '/api/auth/login', { name: 'Meera', pin: '1357' });
    assert.equal(cashierLogin.status, 200);
    var blocked = await request(server, 'POST', '/api/shop', { name: 'Taken Over', gstin: '27ABCDE1234F1Z5' });
    assert.equal(blocked.status, 403);

    sessionCookie = ownerCookie;
    var reset = await request(server, 'POST', '/api/auth/users/' + added.body.id + '/reset-pin', { pin: '8642' });
    assert.equal(reset.status, 200);
    sessionCookie = '';
    var oldPin = await request(server, 'POST', '/api/auth/login', { name: 'Meera', pin: '1357' });
    assert.equal(oldPin.status, 401);
    var newPin = await request(server, 'POST', '/api/auth/login', { name: 'Meera', pin: '8642' });
    assert.equal(newPin.status, 200);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('pending bills can be edited, reprints queue, and returns have a credit note', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var before = store.read().products.filter(function (p) { return p.id === 1; })[0].stock;
    var pending = await request(server, 'POST', '/api/orders', {
      items: [{ id: 1, qty: 2 }],
      paymentMode: 'cash',
      status: 'pending'
    });
    assert.equal(pending.status, 201);
    var queue = await request(server, 'GET', '/api/print-queue');
    assert.equal(queue.status, 200);
    assert.equal(queue.body[0].orderId, pending.body.id);

    var edited = await request(server, 'POST', '/api/orders/' + pending.body.id + '/edit', {
      items: [{ id: 1, qty: 1 }]
    });
    assert.equal(edited.status, 200);
    var stock = store.read().products.filter(function (p) { return p.id === 1; })[0].stock;
    assert.equal(stock, before - 1);

    var locked = await request(server, 'POST', '/api/orders/' + pending.body.id + '/edit', {
      items: [{ id: 1, qty: 1 }],
      status: 'completed'
    });
    assert.equal(locked.status, 200);

    var done = await request(server, 'POST', '/api/orders', {
      items: [{ id: 1, qty: 1 }],
      paymentMode: 'cash'
    });
    var refused = await request(server, 'POST', '/api/orders/' + done.body.id + '/edit', {
      items: [{ id: 1, qty: 1 }]
    });
    assert.equal(refused.status, 400);

    var returned = await request(server, 'POST', '/api/orders/' + done.body.id + '/return', {
      items: [{ id: 1, qty: 1 }]
    });
    var credit = await request(server, 'GET', '/returns/' + returned.body.returnNote.id + '/credit.pdf');
    assert.equal(credit.status, 200);
    assert.equal(String(credit.body).indexOf('%PDF'), 0);

    var gstr = await request(server, 'GET', '/api/reports/gstr1.csv');
    assert.equal(gstr.status, 200);
    assert.equal(String(gstr.body.raw || gstr.body).indexOf('Invoice,Date,Customer'), 0);

    var gst = await request(server, 'GET', '/api/reports/gst-summary');
    assert.equal(gst.status, 200);
    assert.equal(typeof gst.body.inputTax, 'number');
    assert.equal(typeof gst.body.netPayable, 'number');
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('a forgotten owner PIN can be reset with the recovery code', async function () {
  reseed();
  var server = await listen();
  try {
    sessionCookie = '';
    var setup = await request(server, 'POST', '/api/auth/setup', { pin: '2468', name: 'Owner' });
    assert.equal(setup.status, 201);
    assert.equal(typeof setup.body.recoveryCode, 'string');
    assert.equal(setup.body.recoveryCode.length, 10);
    var wrong = await request(server, 'POST', '/api/auth/recover', { code: 'WRONGCODE1', pin: '9753', name: 'Owner' });
    assert.equal(wrong.status, 401);
    var reset = await request(server, 'POST', '/api/auth/recover', {
      code: setup.body.recoveryCode,
      pin: '9753',
      name: 'Owner'
    });
    assert.equal(reset.status, 200);
    var login = await request(server, 'POST', '/api/auth/login', { name: 'Owner', pin: '9753' });
    assert.equal(login.status, 200);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('supplier payments match a bank line and a sample GSTIN cannot be filed', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var purchase = await request(server, 'POST', '/api/purchases', {
      supplier: 'Bank Mill',
      items: [{ id: 3, qty: 1, cost: 100 }]
    });
    assert.equal(purchase.status, 201);
    var paid = await request(server, 'POST', '/api/supplier-payments', {
      supplierId: purchase.body.supplierId,
      amount: purchase.body.total,
      mode: 'neft',
      reference: 'UTR555'
    });
    assert.equal(paid.status, 201);
    var imported = await request(server, 'POST', '/api/bank-lines', {
      csv: '02/03/2022,' + purchase.body.total + ',NEFT BANK MILL,UTR555'
    });
    assert.equal(imported.status, 201);
    var matched = await request(server, 'POST', '/api/bank-lines/match', {});
    assert.equal(matched.status, 200);
    assert.equal(matched.body.matched, 1);
    var filing = await request(server, 'GET', '/api/reports/gstr1.json');
    assert.equal(filing.status, 409);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('a one-time backup resets the owner PIN once and then expires', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var issued = await request(server, 'POST', '/api/auth/backup', {});
    assert.equal(issued.status, 200);
    store.commit(function (db) {
      db.backup.expiresAt = new Date(Date.now() - 1000).toISOString();
    });
    var expired = await request(server, 'POST', '/api/auth/recover', { code: issued.body.code, pin: '1111', name: 'Owner' });
    assert.equal(expired.status, 400);
    var again = await request(server, 'POST', '/api/auth/backup', {});
    sessionCookie = '';
    var reset = await request(server, 'POST', '/api/auth/recover', { code: again.body.code, pin: '2222', name: 'Owner' });
    assert.equal(reset.status, 200);
    var second = await request(server, 'POST', '/api/auth/recover', { code: again.body.code, pin: '3333', name: 'Owner' });
    assert.equal(second.status, 400);
    var login = await request(server, 'POST', '/api/auth/login', { name: 'Owner', pin: '2222' });
    assert.equal(login.status, 200);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('long invoices span pages, labels print, and a short bank line is a part payment', async function () {
  var pdf = require('../lib/pdf');
  var rows = [];
  for (var i = 0; i < 40; i++) rows.push({ name: 'Line ' + i, hsn: '1006', qty: 1, price: 10, gstPercent: 5, line: 10 });
  var buf = pdf.render({ shop: {} }, { id: 9, date: '01/01/2022', customer: 'Walk-in', paymentMode: 'cash' }, {
    rows: rows, subtotal: 400, discount: 0, taxable: 400, tax: 20, cgst: 10, sgst: 10, total: 420
  });
  assert.ok(String(buf).indexOf('/Count 2') !== -1);

  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var labels = await request(server, 'GET', '/api/products/1/labels');
    assert.equal(labels.status, 200);
    assert.ok(String(labels.body.raw || labels.body).indexOf('GRN-001') !== -1);

    var purchase = await request(server, 'POST', '/api/purchases', {
      supplier: 'Part Mill',
      items: [{ id: 3, qty: 1, cost: 100 }]
    });
    var paid = await request(server, 'POST', '/api/supplier-payments', {
      supplierId: purchase.body.supplierId,
      amount: 100,
      mode: 'neft',
      reference: 'PART1'
    });
    assert.equal(paid.status, 201);
    var imported = await request(server, 'POST', '/api/bank-lines', {
      csv: 'Date,Narration,Ref,Withdrawal,Deposit,Balance\n02/03/2022,NEFT PART,PART1,40,,9000'
    });
    assert.equal(imported.status, 201);
    var matched = await request(server, 'POST', '/api/bank-lines/match', {});
    assert.equal(matched.body.matched, 1);
    var view = await request(server, 'GET', '/api/payables');
    assert.equal(view.body.payments[0].banked, 40);
    assert.equal(view.body.payments[0].remaining, 60);

    var shopSaved = await request(server, 'POST', '/api/shop', {
      name: 'Corner Shop Kirana',
      address: 'Sadashiv Peth, Pune',
      phone: '020 0000 0000',
      stateCode: '27',
      gstin: '27ABCDE1234F1Z5'
    });
    assert.equal(shopSaved.status, 200);
    var filing = await request(server, 'GET', '/api/reports/gstr1.json');
    assert.equal(filing.status, 200);
    assert.ok(Array.isArray(filing.body.hsn.data));
    assert.equal(filing.body.doc_issue.doc_det[0].doc_num, 1);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
});

test('full ledger export requires ADMIN_KEY from the environment', async function () {
  reseed();
  var server = await listen();
  try {
    await signIn(server);
    var oldKey = await request(server, 'GET', '/api/admin/export?key=shopledger-admin-2021');
    assert.equal(oldKey.status, 404);
    var opened = await request(server, 'GET', '/api/admin/export?key=' + encodeURIComponent(process.env.ADMIN_KEY));
    assert.equal(opened.status, 200);
    assert.ok(Array.isArray(opened.body.orders));
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
    fs.rmSync(tmpDb, { force: true });
  }
});
