var SCHEMA = '2';

var COUNTERS = [
  'nextOrderId', 'nextSettlementId', 'nextPurchaseId', 'nextReturnId',
  'nextDrawerId', 'nextUserId', 'nextSupplierId', 'nextPaymentId', 'nextBankId'
];

var LISTS = [
  { key: 'products', table: 'products', id: 'id' },
  { key: 'customers', table: 'customers', id: 'id' },
  { key: 'suppliers', table: 'suppliers', id: 'id' },
  { key: 'settlements', table: 'settlements', id: 'id', fk: 'customerId' },
  { key: 'users', table: 'users', id: 'id' },
  { key: 'sessions', table: 'sessions', id: 'id', fk: 'userId' },
  { key: 'coupons', table: 'coupons', id: 'code' },
  { key: 'drawerCloses', table: 'drawer_closes', id: 'id' },
  { key: 'printQueue', table: 'print_queue', id: null },
  { key: 'supplierPayments', table: 'supplier_payments', id: 'id', fk: 'supplierId' },
  { key: 'bankLines', table: 'bank_lines', id: 'id' }
];

function execSchema(sql) {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS products (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS customers (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS suppliers (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS orders (seq INTEGER NOT NULL, id INTEGER NOT NULL, customer_id INTEGER, status TEXT, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS order_items (order_id INTEGER NOT NULL, line_no INTEGER NOT NULL, product_id INTEGER, doc TEXT NOT NULL, PRIMARY KEY (order_id, line_no));' +
    'CREATE TABLE IF NOT EXISTS settlements (seq INTEGER NOT NULL, id INTEGER NOT NULL, customer_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS purchases (seq INTEGER NOT NULL, id INTEGER NOT NULL, supplier_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS purchase_items (purchase_id INTEGER NOT NULL, line_no INTEGER NOT NULL, product_id INTEGER, doc TEXT NOT NULL, PRIMARY KEY (purchase_id, line_no));' +
    'CREATE TABLE IF NOT EXISTS returns (seq INTEGER NOT NULL, id INTEGER NOT NULL, order_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS return_items (return_id INTEGER NOT NULL, line_no INTEGER NOT NULL, product_id INTEGER, doc TEXT NOT NULL, PRIMARY KEY (return_id, line_no));' +
    'CREATE TABLE IF NOT EXISTS users (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS sessions (seq INTEGER NOT NULL, id TEXT NOT NULL, user_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS coupons (seq INTEGER NOT NULL, code TEXT NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS drawer_closes (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS print_queue (seq INTEGER NOT NULL, order_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS supplier_payments (seq INTEGER NOT NULL, id INTEGER NOT NULL, supplier_id INTEGER, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS bank_lines (seq INTEGER NOT NULL, id INTEGER NOT NULL, doc TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL);'
  );
}

function metaGet(sql, key) {
  var row = sql.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

function metaSet(sql, key, value) {
  sql.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

function parseDoc(text) {
  return JSON.parse(text);
}

function ready(sql) {
  return metaGet(sql, 'schema') === SCHEMA;
}

function saveList(sql, spec, rows) {
  sql.prepare('DELETE FROM ' + spec.table).run();
  if (!rows || !rows.length) return;
  var stmt;
  if (spec.table === 'print_queue') {
    stmt = sql.prepare('INSERT INTO print_queue (seq, order_id, doc) VALUES (?, ?, ?)');
    rows.forEach(function (row, idx) {
      stmt.run(idx, row.orderId == null ? null : Number(row.orderId), JSON.stringify(row));
    });
    return;
  }
  if (spec.table === 'coupons') {
    stmt = sql.prepare('INSERT INTO coupons (seq, code, doc) VALUES (?, ?, ?)');
    rows.forEach(function (row, idx) {
      stmt.run(idx, String(row.code || ''), JSON.stringify(row));
    });
    return;
  }
  if (spec.table === 'sessions') {
    stmt = sql.prepare('INSERT INTO sessions (seq, id, user_id, doc) VALUES (?, ?, ?, ?)');
    rows.forEach(function (row, idx) {
      stmt.run(idx, String(row.id || ''), row.userId == null ? null : Number(row.userId), JSON.stringify(row));
    });
    return;
  }
  var fkCol = spec.fk ? spec.fk.replace(/[A-Z]/g, function (ch) { return '_' + ch.toLowerCase(); }) : null;
  if (spec.table === 'settlements') fkCol = 'customer_id';
  if (spec.table === 'supplier_payments') fkCol = 'supplier_id';
  var sqlText = fkCol
    ? 'INSERT INTO ' + spec.table + ' (seq, id, ' + fkCol + ', doc) VALUES (?, ?, ?, ?)'
    : 'INSERT INTO ' + spec.table + ' (seq, id, doc) VALUES (?, ?, ?)';
  stmt = sql.prepare(sqlText);
  rows.forEach(function (row, idx) {
    var id = spec.id === 'code' ? row.code : row.id;
    if (fkCol) stmt.run(idx, Number(id), row[spec.fk] == null ? null : Number(row[spec.fk]), JSON.stringify(row));
    else stmt.run(idx, Number(id), JSON.stringify(row));
  });
}

function saveNested(sql, parentTable, childTable, parents, parentKey) {
  sql.prepare('DELETE FROM ' + childTable).run();
  sql.prepare('DELETE FROM ' + parentTable).run();
  if (!parents || !parents.length) return;
  var parentSql = parentTable === 'orders'
    ? 'INSERT INTO orders (seq, id, customer_id, status, doc) VALUES (?, ?, ?, ?, ?)'
    : parentTable === 'purchases'
      ? 'INSERT INTO purchases (seq, id, supplier_id, doc) VALUES (?, ?, ?, ?)'
      : 'INSERT INTO returns (seq, id, order_id, doc) VALUES (?, ?, ?, ?)';
  var parentStmt = sql.prepare(parentSql);
  var childStmt = sql.prepare('INSERT INTO ' + childTable + ' ( ' + parentKey + ', line_no, product_id, doc) VALUES (?, ?, ?, ?)');
  parents.forEach(function (row, idx) {
    var children = row.items || [];
    var head = {};
    Object.keys(row).forEach(function (key) {
      if (key !== 'items') head[key] = row[key];
    });
    if (parentTable === 'orders') {
      parentStmt.run(idx, Number(row.id), row.customerId == null ? null : Number(row.customerId), String(row.status || ''), JSON.stringify(head));
    } else if (parentTable === 'purchases') {
      parentStmt.run(idx, Number(row.id), row.supplierId == null ? null : Number(row.supplierId), JSON.stringify(head));
    } else {
      parentStmt.run(idx, Number(row.id), row.orderId == null ? null : Number(row.orderId), JSON.stringify(head));
    }
    children.forEach(function (line, lineNo) {
      childStmt.run(Number(row.id), lineNo, line.id == null ? null : Number(line.id), JSON.stringify(line));
    });
  });
}

exports.install = function (sql) {
  execSchema(sql);
};

exports.ready = ready;

exports.save = function (sql, db) {
  var counters = {};
  COUNTERS.forEach(function (key) {
    if (db[key] != null) counters[key] = db[key];
  });
  metaSet(sql, 'counters', JSON.stringify(counters));
  metaSet(sql, 'shop', JSON.stringify(db.shop || {}));
  metaSet(sql, 'auth', JSON.stringify(db.auth || null));
  metaSet(sql, 'recovery', JSON.stringify(db.recovery || null));
  LISTS.forEach(function (spec) {
    saveList(sql, spec, db[spec.key] || []);
  });
  saveNested(sql, 'orders', 'order_items', db.orders || [], 'order_id');
  saveNested(sql, 'purchases', 'purchase_items', db.purchases || [], 'purchase_id');
  saveNested(sql, 'returns', 'return_items', db.returns || [], 'return_id');
  metaSet(sql, 'schema', SCHEMA);
};

function loadList(sql, spec) {
  var rows = sql.prepare('SELECT doc FROM ' + spec.table + ' ORDER BY seq').all();
  return rows.map(function (row) { return parseDoc(row.doc); });
}

function loadNested(sql, parentTable, childTable, parentKey) {
  var parents = sql.prepare('SELECT id, doc FROM ' + parentTable + ' ORDER BY seq').all();
  var lines = sql.prepare('SELECT ' + parentKey + ' AS parent_id, line_no, doc FROM ' + childTable + ' ORDER BY line_no').all();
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

exports.load = function (sql) {
  var counters = {};
  try { counters = JSON.parse(metaGet(sql, 'counters') || '{}'); } catch (err) { counters = {}; }
  var db = {};
  COUNTERS.forEach(function (key) {
    if (counters[key] != null) db[key] = counters[key];
  });
  try { db.shop = JSON.parse(metaGet(sql, 'shop') || '{}'); } catch (err) { db.shop = {}; }
  try { db.auth = JSON.parse(metaGet(sql, 'auth') || 'null'); } catch (err) { db.auth = null; }
  try { db.recovery = JSON.parse(metaGet(sql, 'recovery') || 'null'); } catch (err) { db.recovery = null; }
  if (!db.auth) delete db.auth;
  if (!db.recovery) delete db.recovery;
  LISTS.forEach(function (spec) {
    db[spec.key] = loadList(sql, spec);
  });
  db.orders = loadNested(sql, 'orders', 'order_items', 'order_id');
  db.purchases = loadNested(sql, 'purchases', 'purchase_items', 'purchase_id');
  db.returns = loadNested(sql, 'returns', 'return_items', 'return_id');
  return db;
};

exports.counts = function (sql) {
  function n(table) {
    return sql.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n;
  }
  return {
    engine: 'sqlite',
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
  for (var i = entries.length - 1; i >= 0; i--) {
    ins.run(entries[i].ts || '', entries[i].action || '', entries[i].details || '');
  }
};
