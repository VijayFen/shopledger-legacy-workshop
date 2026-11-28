var SCHEMA = '3';

var COUNTERS = [
  'nextOrderId', 'nextSettlementId', 'nextPurchaseId', 'nextReturnId',
  'nextDrawerId', 'nextUserId', 'nextSupplierId', 'nextPaymentId', 'nextBankId', 'nextApplicationId'
];

var DOC_LISTS = [
  { key: 'suppliers', table: 'suppliers', id: 'id' },
  { key: 'settlements', table: 'settlements', id: 'id', fk: 'customerId' },
  { key: 'users', table: 'users', id: 'id' },
  { key: 'sessions', table: 'sessions', id: 'id', fk: 'userId' },
  { key: 'coupons', table: 'coupons', id: 'code' },
  { key: 'drawerCloses', table: 'drawer_closes', id: 'id' },
  { key: 'printQueue', table: 'print_queue', id: null }
];

function str(v) { return v == null ? '' : String(v); }
function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
function numOrNull(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }

function execSchema(sql) {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS suppliers (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS settlements (seq INTEGER NOT NULL, id INTEGER NOT NULL, customer_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS returns (seq INTEGER NOT NULL, id INTEGER NOT NULL, order_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS return_items (return_id INTEGER NOT NULL, line_no INTEGER NOT NULL, product_id INTEGER, doc TEXT NOT NULL, PRIMARY KEY (return_id, line_no));' +
    'CREATE TABLE IF NOT EXISTS users (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS sessions (seq INTEGER NOT NULL, id TEXT NOT NULL, user_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS coupons (seq INTEGER NOT NULL, code TEXT NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS drawer_closes (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS print_queue (seq INTEGER NOT NULL, order_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL);'
  );
}

function columnSchema(sql) {
  sql.exec(
    'DROP TABLE IF EXISTS products;' +
    'DROP TABLE IF EXISTS customers;' +
    'DROP TABLE IF EXISTS orders;' +
    'DROP TABLE IF EXISTS order_items;' +
    'DROP TABLE IF EXISTS purchases;' +
    'DROP TABLE IF EXISTS purchase_items;' +
    'DROP TABLE IF EXISTS supplier_payments;' +
    'DROP TABLE IF EXISTS bank_lines;' +
    'DROP TABLE IF EXISTS bank_applications;' +
    'CREATE TABLE products (seq INTEGER NOT NULL, id INTEGER NOT NULL, sku TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, unit TEXT NOT NULL, hsn TEXT NOT NULL, barcode TEXT NOT NULL, price REAL NOT NULL, stock REAL NOT NULL, reserved REAL NOT NULL, reorder_level REAL NOT NULL);' +
    'CREATE TABLE customers (seq INTEGER NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, type TEXT NOT NULL, gstin TEXT NOT NULL, credit_limit REAL NOT NULL, opening_balance REAL NOT NULL, total_billed REAL NOT NULL, total_settled REAL NOT NULL, balance REAL NOT NULL);' +
    'CREATE TABLE orders (seq INTEGER NOT NULL, id INTEGER NOT NULL, date TEXT NOT NULL, customer TEXT NOT NULL, customer_id INTEGER, customer_phone TEXT NOT NULL, customer_gstin TEXT NOT NULL, payment_mode TEXT NOT NULL, status TEXT NOT NULL, coupon TEXT NOT NULL, subtotal REAL NOT NULL, discount REAL NOT NULL, tax REAL NOT NULL, total REAL NOT NULL, returned_total REAL NOT NULL, returned_tax REAL NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT NOT NULL, cancelled_at_iso TEXT NOT NULL, cancel_reason TEXT NOT NULL);' +
    'CREATE TABLE order_items (order_id INTEGER NOT NULL, line_no INTEGER NOT NULL, product_id INTEGER, sku TEXT NOT NULL, name TEXT NOT NULL, hsn TEXT NOT NULL, gst_rate REAL, price REAL NOT NULL, qty REAL NOT NULL, returned_qty REAL NOT NULL, PRIMARY KEY (order_id, line_no));' +
    'CREATE TABLE purchases (seq INTEGER NOT NULL, id INTEGER NOT NULL, date TEXT NOT NULL, created_at TEXT NOT NULL, supplier TEXT NOT NULL, supplier_id INTEGER, supplier_gstin TEXT NOT NULL, note TEXT NOT NULL, taxable REAL NOT NULL, input_tax REAL NOT NULL, total REAL NOT NULL);' +
    'CREATE TABLE purchase_items (purchase_id INTEGER NOT NULL, line_no INTEGER NOT NULL, product_id INTEGER, sku TEXT NOT NULL, name TEXT NOT NULL, hsn TEXT NOT NULL, qty REAL NOT NULL, cost REAL NOT NULL, gst_percent REAL NOT NULL, taxable REAL NOT NULL, input_tax REAL NOT NULL, line_total REAL NOT NULL, PRIMARY KEY (purchase_id, line_no));' +
    'CREATE TABLE supplier_payments (seq INTEGER NOT NULL, id INTEGER NOT NULL, supplier_id INTEGER, supplier TEXT NOT NULL, amount REAL NOT NULL, mode TEXT NOT NULL, reference TEXT NOT NULL, note TEXT NOT NULL, date TEXT NOT NULL, created_at TEXT NOT NULL);' +
    'CREATE TABLE bank_lines (seq INTEGER NOT NULL, id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, narration TEXT NOT NULL, reference TEXT NOT NULL);' +
    'CREATE TABLE bank_applications (id INTEGER NOT NULL, bank_line_id INTEGER NOT NULL, kind TEXT NOT NULL, target_id INTEGER NOT NULL, amount REAL NOT NULL);'
  );
}

function metaGet(sql, key) {
  var row = sql.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

function metaSet(sql, key, value) {
  sql.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

function parseDoc(text) { return JSON.parse(text); }

function ready(sql) { return metaGet(sql, 'schema') === SCHEMA; }

function saveDocList(sql, spec, rows) {
  sql.prepare('DELETE FROM ' + spec.table).run();
  if (!rows || !rows.length) return;
  if (spec.table === 'print_queue') {
    var printStmt = sql.prepare('INSERT INTO print_queue (seq, order_id, doc) VALUES (?, ?, ?)');
    rows.forEach(function (row, idx) {
      printStmt.run(idx, row.orderId == null ? null : Number(row.orderId), JSON.stringify(row));
    });
    return;
  }
  if (spec.table === 'coupons') {
    var couponStmt = sql.prepare('INSERT INTO coupons (seq, code, doc) VALUES (?, ?, ?)');
    rows.forEach(function (row, idx) { couponStmt.run(idx, String(row.code || ''), JSON.stringify(row)); });
    return;
  }
  if (spec.table === 'sessions') {
    var sessionStmt = sql.prepare('INSERT INTO sessions (seq, id, user_id, doc) VALUES (?, ?, ?, ?)');
    rows.forEach(function (row, idx) {
      sessionStmt.run(idx, String(row.id || ''), row.userId == null ? null : Number(row.userId), JSON.stringify(row));
    });
    return;
  }
  var fkCol = spec.table === 'settlements' ? 'customer_id' : null;
  var sqlText = fkCol
    ? 'INSERT INTO ' + spec.table + ' (seq, id, ' + fkCol + ', doc) VALUES (?, ?, ?, ?)'
    : 'INSERT INTO ' + spec.table + ' (seq, id, doc) VALUES (?, ?, ?)';
  var stmt = sql.prepare(sqlText);
  rows.forEach(function (row, idx) {
    if (fkCol) stmt.run(idx, Number(row.id), row[spec.fk] == null ? null : Number(row[spec.fk]), JSON.stringify(row));
    else stmt.run(idx, Number(row.id), JSON.stringify(row));
  });
}

function saveReturns(sql, parents) {
  sql.prepare('DELETE FROM return_items').run();
  sql.prepare('DELETE FROM returns').run();
  if (!parents || !parents.length) return;
  var parentStmt = sql.prepare('INSERT INTO returns (seq, id, order_id, doc) VALUES (?, ?, ?, ?)');
  var childStmt = sql.prepare('INSERT INTO return_items (return_id, line_no, product_id, doc) VALUES (?, ?, ?, ?)');
  parents.forEach(function (row, idx) {
    var head = {};
    Object.keys(row).forEach(function (key) { if (key !== 'items') head[key] = row[key]; });
    parentStmt.run(idx, Number(row.id), row.orderId == null ? null : Number(row.orderId), JSON.stringify(head));
    (row.items || []).forEach(function (line, lineNo) {
      childStmt.run(Number(row.id), lineNo, line.id == null ? null : Number(line.id), JSON.stringify(line));
    });
  });
}

function saveColumns(sql, db) {
  columnSchema(sql);
  var productStmt = sql.prepare('INSERT INTO products (seq, id, sku, name, category, unit, hsn, barcode, price, stock, reserved, reorder_level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  (db.products || []).forEach(function (row, idx) {
    productStmt.run(idx, num(row.id), str(row.sku), str(row.name), str(row.category), str(row.unit || 'unit'), str(row.hsn), str(row.barcode), num(row.price), num(row.stock), num(row.reserved), num(row.reorderLevel || 10));
  });
  var customerStmt = sql.prepare('INSERT INTO customers (seq, id, name, phone, type, gstin, credit_limit, opening_balance, total_billed, total_settled, balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  (db.customers || []).forEach(function (row, idx) {
    customerStmt.run(idx, num(row.id), str(row.name), str(row.phone), str(row.type), str(row.gstin), num(row.creditLimit), num(row.openingBalance), num(row.totalBilled), num(row.totalSettled), num(row.balance));
  });
  var orderStmt = sql.prepare('INSERT INTO orders (seq, id, date, customer, customer_id, customer_phone, customer_gstin, payment_mode, status, coupon, subtotal, discount, tax, total, returned_total, returned_tax, created_at, cancelled_at, cancelled_at_iso, cancel_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  var itemStmt = sql.prepare('INSERT INTO order_items (order_id, line_no, product_id, sku, name, hsn, gst_rate, price, qty, returned_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  (db.orders || []).forEach(function (row, idx) {
    orderStmt.run(idx, num(row.id), str(row.date), str(row.customer), numOrNull(row.customerId), str(row.customerPhone), str(row.customerGstin), str(row.paymentMode), str(row.status), str(row.coupon), num(row.subtotal), num(row.discount), num(row.tax), num(row.total), num(row.returnedTotal), num(row.returnedTax), str(row.createdAt), str(row.cancelledAt), str(row.cancelledAtIso), str(row.cancelReason));
    (row.items || []).forEach(function (line, lineNo) {
      itemStmt.run(num(row.id), lineNo, numOrNull(line.id), str(line.sku), str(line.name), str(line.hsn), line.gstRate == null ? null : num(line.gstRate), num(line.price), num(line.qty), num(line.returnedQty));
    });
  });
  var purchaseStmt = sql.prepare('INSERT INTO purchases (seq, id, date, created_at, supplier, supplier_id, supplier_gstin, note, taxable, input_tax, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  var purchaseItemStmt = sql.prepare('INSERT INTO purchase_items (purchase_id, line_no, product_id, sku, name, hsn, qty, cost, gst_percent, taxable, input_tax, line_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  (db.purchases || []).forEach(function (row, idx) {
    purchaseStmt.run(idx, num(row.id), str(row.date), str(row.createdAt), str(row.supplier), numOrNull(row.supplierId), str(row.supplierGstin), str(row.note), num(row.taxable), num(row.inputTax), num(row.total));
    (row.items || []).forEach(function (line, lineNo) {
      purchaseItemStmt.run(num(row.id), lineNo, numOrNull(line.id), str(line.sku), str(line.name), str(line.hsn), num(line.qty), num(line.cost), num(line.gstPercent), num(line.taxable), num(line.inputTax), num(line.lineTotal));
    });
  });
  var payStmt = sql.prepare('INSERT INTO supplier_payments (seq, id, supplier_id, supplier, amount, mode, reference, note, date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  (db.supplierPayments || []).forEach(function (row, idx) {
    payStmt.run(idx, num(row.id), numOrNull(row.supplierId), str(row.supplier), num(row.amount), str(row.mode), str(row.reference), str(row.note), str(row.date), str(row.createdAt));
  });
  var bankStmt = sql.prepare('INSERT INTO bank_lines (seq, id, date, amount, narration, reference) VALUES (?, ?, ?, ?, ?, ?)');
  (db.bankLines || []).forEach(function (row, idx) {
    bankStmt.run(idx, num(row.id), str(row.date), num(row.amount), str(row.narration), str(row.reference));
  });
  var appStmt = sql.prepare('INSERT INTO bank_applications (id, bank_line_id, kind, target_id, amount) VALUES (?, ?, ?, ?, ?)');
  (db.bankApplications || []).forEach(function (row) {
    appStmt.run(num(row.id), num(row.bankLineId), str(row.kind), num(row.targetId), num(row.amount));
  });
}

function loadDocList(sql, spec) {
  var exists = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(spec.table);
  if (!exists) return [];
  return sql.prepare('SELECT doc FROM ' + spec.table + ' ORDER BY seq').all().map(function (row) { return parseDoc(row.doc); });
}

function loadReturns(sql) {
  var exists = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'returns'").get();
  if (!exists) return [];
  var parents = sql.prepare('SELECT id, doc FROM returns ORDER BY seq').all();
  var lines = sql.prepare('SELECT return_id AS parent_id, line_no, doc FROM return_items ORDER BY line_no').all();
  var grouped = {};
  lines.forEach(function (line) {
    var key = String(line.parent_id);
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(parseDoc(line.doc));
  });
  return parents.map(function (row) {
    var doc = parseDoc(row.doc);
    doc.items = grouped[String(row.id)] || [];
    return doc;
  });
}

function loadLegacy(sql) {
  var counters = {};
  try { counters = JSON.parse(metaGet(sql, 'counters') || '{}'); } catch (err) { counters = {}; }
  var db = {};
  COUNTERS.forEach(function (key) { if (counters[key] != null) db[key] = counters[key]; });
  try { db.shop = JSON.parse(metaGet(sql, 'shop') || '{}'); } catch (err) { db.shop = {}; }
  try { db.auth = JSON.parse(metaGet(sql, 'auth') || 'null'); } catch (err) { db.auth = null; }
  try { db.recovery = JSON.parse(metaGet(sql, 'recovery') || 'null'); } catch (err) { db.recovery = null; }
  try { db.backup = JSON.parse(metaGet(sql, 'backup') || 'null'); } catch (err) { db.backup = null; }
  if (!db.auth) delete db.auth;
  if (!db.recovery) delete db.recovery;
  if (!db.backup) delete db.backup;
  ['products', 'customers', 'suppliers', 'settlements', 'users', 'coupons', 'drawerCloses', 'printQueue', 'supplierPayments', 'bankLines'].forEach(function (key) {
    var table = key === 'drawerCloses' ? 'drawer_closes' : key === 'supplierPayments' ? 'supplier_payments' : key === 'bankLines' ? 'bank_lines' : key === 'printQueue' ? 'print_queue' : key;
    var exists = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    db[key] = exists ? sql.prepare('SELECT doc FROM ' + table + ' ORDER BY seq').all().map(function (row) { return parseDoc(row.doc); }) : [];
  });
  var sessionsExist = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get();
  db.sessions = sessionsExist ? sql.prepare('SELECT doc FROM sessions ORDER BY seq').all().map(function (row) { return parseDoc(row.doc); }) : [];
  function nested(parent, child, keyName) {
    var exists = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(parent);
    if (!exists) return [];
    var parents = sql.prepare('SELECT id, doc FROM ' + parent + ' ORDER BY seq').all();
    var lines = sql.prepare('SELECT ' + keyName + ' AS parent_id, doc FROM ' + child + ' ORDER BY line_no').all();
    var grouped = {};
    lines.forEach(function (line) {
      var key = String(line.parent_id);
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(parseDoc(line.doc));
    });
    return parents.map(function (row) {
      var doc = parseDoc(row.doc);
      doc.items = grouped[String(row.id)] || [];
      return doc;
    });
  }
  db.orders = nested('orders', 'order_items', 'order_id');
  db.purchases = nested('purchases', 'purchase_items', 'purchase_id');
  db.returns = nested('returns', 'return_items', 'return_id');
  db.bankApplications = [];
  return db;
}

function loadColumns(sql) {
  var counters = {};
  try { counters = JSON.parse(metaGet(sql, 'counters') || '{}'); } catch (err) { counters = {}; }
  var db = {};
  COUNTERS.forEach(function (key) { if (counters[key] != null) db[key] = counters[key]; });
  try { db.shop = JSON.parse(metaGet(sql, 'shop') || '{}'); } catch (err) { db.shop = {}; }
  try { db.auth = JSON.parse(metaGet(sql, 'auth') || 'null'); } catch (err) { db.auth = null; }
  try { db.recovery = JSON.parse(metaGet(sql, 'recovery') || 'null'); } catch (err) { db.recovery = null; }
  try { db.backup = JSON.parse(metaGet(sql, 'backup') || 'null'); } catch (err) { db.backup = null; }
  if (!db.auth) delete db.auth;
  if (!db.recovery) delete db.recovery;
  if (!db.backup) delete db.backup;
  db.products = sql.prepare('SELECT * FROM products ORDER BY seq').all().map(function (row) {
    return { id: row.id, sku: row.sku, name: row.name, category: row.category, unit: row.unit, hsn: row.hsn, barcode: row.barcode, price: row.price, stock: row.stock, reserved: row.reserved, reorderLevel: row.reorder_level };
  });
  db.customers = sql.prepare('SELECT * FROM customers ORDER BY seq').all().map(function (row) {
    return { id: row.id, name: row.name, phone: row.phone, type: row.type, gstin: row.gstin, creditLimit: row.credit_limit, openingBalance: row.opening_balance, totalBilled: row.total_billed, totalSettled: row.total_settled, balance: row.balance };
  });
  var items = sql.prepare('SELECT * FROM order_items ORDER BY line_no').all();
  var itemsByOrder = {};
  items.forEach(function (line) {
    var key = String(line.order_id);
    if (!itemsByOrder[key]) itemsByOrder[key] = [];
    var entry = { id: line.product_id, sku: line.sku, name: line.name, hsn: line.hsn, price: line.price, qty: line.qty, returnedQty: line.returned_qty };
    if (line.gst_rate != null) entry.gstRate = line.gst_rate;
    itemsByOrder[key].push(entry);
  });
  db.orders = sql.prepare('SELECT * FROM orders ORDER BY seq').all().map(function (row) {
    return {
      id: row.id, date: row.date, customer: row.customer, customerId: row.customer_id, customerPhone: row.customer_phone,
      customerGstin: row.customer_gstin, paymentMode: row.payment_mode, status: row.status, coupon: row.coupon,
      subtotal: row.subtotal, discount: row.discount, tax: row.tax, total: row.total, returnedTotal: row.returned_total,
      returnedTax: row.returned_tax, createdAt: row.created_at, cancelledAt: row.cancelled_at, cancelledAtIso: row.cancelled_at_iso,
      cancelReason: row.cancel_reason, items: itemsByOrder[String(row.id)] || []
    };
  });
  var purchaseItems = sql.prepare('SELECT * FROM purchase_items ORDER BY line_no').all();
  var purchaseMap = {};
  purchaseItems.forEach(function (line) {
    var key = String(line.purchase_id);
    if (!purchaseMap[key]) purchaseMap[key] = [];
    purchaseMap[key].push({ id: line.product_id, sku: line.sku, name: line.name, hsn: line.hsn, qty: line.qty, cost: line.cost, gstPercent: line.gst_percent, taxable: line.taxable, inputTax: line.input_tax, lineTotal: line.line_total });
  });
  db.purchases = sql.prepare('SELECT * FROM purchases ORDER BY seq').all().map(function (row) {
    return { id: row.id, date: row.date, createdAt: row.created_at, supplier: row.supplier, supplierId: row.supplier_id, supplierGstin: row.supplier_gstin, note: row.note, taxable: row.taxable, inputTax: row.input_tax, total: row.total, items: purchaseMap[String(row.id)] || [] };
  });
  db.supplierPayments = sql.prepare('SELECT * FROM supplier_payments ORDER BY seq').all().map(function (row) {
    return { id: row.id, supplierId: row.supplier_id, supplier: row.supplier, amount: row.amount, mode: row.mode, reference: row.reference, note: row.note, date: row.date, createdAt: row.created_at };
  });
  db.bankLines = sql.prepare('SELECT * FROM bank_lines ORDER BY seq').all().map(function (row) {
    return { id: row.id, date: row.date, amount: row.amount, narration: row.narration, reference: row.reference };
  });
  db.bankApplications = sql.prepare('SELECT * FROM bank_applications').all().map(function (row) {
    return { id: row.id, bankLineId: row.bank_line_id, kind: row.kind, targetId: row.target_id, amount: row.amount };
  });
  DOC_LISTS.forEach(function (spec) { db[spec.key] = loadDocList(sql, spec); });
  db.returns = loadReturns(sql);
  return db;
}

exports.install = function (sql) { execSchema(sql); };
exports.ready = ready;
exports.isLegacy = function (sql) { return metaGet(sql, 'schema') === '2'; };

exports.save = function (sql, db) {
  var prior = metaGet(sql, 'schema');
  var counters = {};
  COUNTERS.forEach(function (key) { if (db[key] != null) counters[key] = db[key]; });
  metaSet(sql, 'counters', JSON.stringify(counters));
  metaSet(sql, 'shop', JSON.stringify(db.shop || {}));
  metaSet(sql, 'auth', JSON.stringify(db.auth || null));
  metaSet(sql, 'recovery', JSON.stringify(db.recovery || null));
  metaSet(sql, 'backup', JSON.stringify(db.backup || null));
  if (prior !== '3') {
    DOC_LISTS.forEach(function (spec) { saveDocList(sql, spec, db[spec.key] || []); });
    saveReturns(sql, db.returns || []);
  } else {
    DOC_LISTS.forEach(function (spec) { saveDocList(sql, spec, db[spec.key] || []); });
    saveReturns(sql, db.returns || []);
  }
  saveColumns(sql, db);
  metaSet(sql, 'schema', SCHEMA);
};

exports.load = function (sql) {
  if (metaGet(sql, 'schema') === '3') return loadColumns(sql);
  return loadLegacy(sql);
};

exports.counts = function (sql) {
  function n(table) { return sql.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n; }
  var cols = sql.prepare('PRAGMA table_info(products)').all().map(function (col) { return col.name; });
  return {
    engine: 'sqlite',
    columnar: cols.indexOf('sku') !== -1 && cols.indexOf('doc') === -1,
    products: n('products'),
    orderItems: n('order_items'),
    purchaseItems: n('purchase_items'),
    customers: n('customers'),
    supplierPayments: n('supplier_payments'),
    bankLines: n('bank_lines')
  };
};

exports.importAudit = function (sql, entries) {
  var count = sql.prepare('SELECT COUNT(*) AS n FROM audit').get().n;
  if (count || !entries || !entries.length) return;
  var ins = sql.prepare('INSERT INTO audit (ts, action, details) VALUES (?, ?, ?)');
  for (var i = entries.length - 1; i >= 0; i--) ins.run(entries[i].ts || '', entries[i].action || '', entries[i].details || '');
};
