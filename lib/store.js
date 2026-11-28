var fs = require('fs');
var path = require('path');
var config = require('../config');
var relational = require('./relational');

var DB_FILE = process.env.SHOPLEDGER_DB || path.join(__dirname, '..', 'data', 'shopledger.sqlite');
var USE_JSON = /\.json$/i.test(DB_FILE);
var sqlHandle = null;

function seedCoupons() {
  return Object.keys(config.coupons || {}).map(function (code) {
    var c = config.coupons[code];
    return {
      code: code,
      type: c.type,
      value: c.value,
      minOrder: c.minOrder || 0,
      maxDiscount: c.maxDiscount == null ? null : c.maxDiscount,
      active: c.active !== false,
      description: c.description || ''
    };
  });
}

function ensureStructure(db) {
  if (!db.products) db.products = [];
  if (!db.orders) db.orders = [];
  if (!db.customers) db.customers = [];
  if (!db.settlements) db.settlements = [];
  if (!db.auditLog) db.auditLog = [];
  if (!db.purchases) db.purchases = [];
  if (!db.returns) db.returns = [];
  if (!db.drawerCloses) db.drawerCloses = [];
  if (!db.sessions) db.sessions = [];
  if (!db.coupons) db.coupons = seedCoupons();
  if (!db.shop) db.shop = {};
  if (!db.users) db.users = [];
  if (!db.suppliers) db.suppliers = [];
  if (!db.printQueue) db.printQueue = [];
  if (!db.supplierPayments) db.supplierPayments = [];
  if (!db.bankLines) db.bankLines = [];
  if (!db.nextUserId) db.nextUserId = 1;
  if (!db.nextSupplierId) db.nextSupplierId = 1;
  if (!db.nextOrderId) db.nextOrderId = 1001;
  if (!db.nextSettlementId) db.nextSettlementId = 501;
  if (!db.nextPurchaseId) db.nextPurchaseId = 801;
  if (!db.nextReturnId) db.nextReturnId = 901;
  if (!db.nextDrawerId) db.nextDrawerId = 1;
  if (!db.nextPaymentId) db.nextPaymentId = 1;
  if (!db.nextBankId) db.nextBankId = 1;
  if (!db.nextApplicationId) db.nextApplicationId = 1;
  if (!db.bankApplications) db.bankApplications = [];
  return db;
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withLock(fn) {
  var lockPath = DB_FILE + '.lock';
  var started = Date.now();
  for (;;) {
    var fd;
    try {
      fd = fs.openSync(lockPath, 'wx');
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      try {
        var st = fs.statSync(lockPath);
        if (Date.now() - st.mtimeMs > 15000) fs.unlinkSync(lockPath);
      } catch (ignore) {}
      if (Date.now() - started > 5000) {
        var busy = new Error('Another counter is saving the ledger. Try again.');
        busy.status = 503;
        busy.expose = true;
        throw busy;
      }
      sleepMs(40);
      continue;
    }
    try {
      return fn();
    } finally {
      fs.closeSync(fd);
      try { fs.unlinkSync(lockPath); } catch (ignore) {}
    }
  }
}

function seedDocument() {
  var jsonPath = path.join(path.dirname(DB_FILE), 'db.json');
  if (!fs.existsSync(jsonPath)) return {};
  return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
}

function openSql() {
  if (sqlHandle) return sqlHandle;
  var sqlite = require('node:sqlite');
  sqlHandle = new sqlite.DatabaseSync(DB_FILE);
  relational.install(sqlHandle);
  if (!relational.ready(sqlHandle)) {
    var doc = {};
    if (relational.isLegacy(sqlHandle)) {
      doc = relational.load(sqlHandle);
    } else {
      var legacy = null;
      try {
        legacy = sqlHandle.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ledger'").get();
      } catch (err) { legacy = null; }
      if (legacy) {
        var row = sqlHandle.prepare('SELECT doc FROM ledger WHERE id = 1').get();
        if (row && row.doc) doc = JSON.parse(row.doc);
      }
      if (!doc.products && !doc.orders) doc = seedDocument();
      relational.importAudit(sqlHandle, doc.auditLog || []);
    }
    relational.save(sqlHandle, ensureStructure(doc));
  }
  return sqlHandle;
}

function loadSql(sql) {
  var db = ensureStructure(relational.load(sql));
  db.auditLog = sql.prepare('SELECT ts, action, details FROM audit ORDER BY id DESC LIMIT 5000').all();
  return db;
}

function read(insideCommit) {
  if (!USE_JSON) {
    try {
      return loadSql(openSql());
    } catch (err) {
      var parseErr = new Error('Ledger database is damaged. Restore shopledger.sqlite from a backup before continuing.');
      parseErr.status = 500;
      throw parseErr;
    }
  }
  var raw;
  try {
    raw = fs.readFileSync(DB_FILE, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      var empty = ensureStructure({});
      if (!insideCommit) exports.write(empty);
      return empty;
    }
    var readErr = new Error('Could not read the shop ledger');
    readErr.status = 500;
    throw readErr;
  }
  try {
    return ensureStructure(JSON.parse(raw));
  } catch (err) {
    var parseErr = new Error('Ledger file is damaged. Restore data/db.json from a backup before continuing.');
    parseErr.status = 500;
    throw parseErr;
  }
}

exports.read = function () { return read(false); };

function writeUnlocked(db) {
  ensureStructure(db);
  var inserts = db._auditInserts || [];
  delete db._auditInserts;
  var payload = JSON.stringify(db, null, 2);
  if (USE_JSON) {
    var tmp = DB_FILE + '.tmp.json';
    fs.writeFileSync(tmp, payload);
    fs.renameSync(tmp, DB_FILE);
    return;
  }
  var sql = openSql();
  relational.save(sql, db);
  if (inserts.length) {
    var ins = sql.prepare('INSERT INTO audit (ts, action, details) VALUES (?, ?, ?)');
    for (var i = inserts.length - 1; i >= 0; i--) {
      ins.run(inserts[i].ts, inserts[i].action, inserts[i].details);
    }
  }
}

exports.write = function (db) {
  if (USE_JSON) {
    withLock(function () { writeUnlocked(db); });
    return;
  }
  var sql = openSql();
  sql.exec('BEGIN IMMEDIATE');
  try {
    writeUnlocked(db);
    sql.exec('COMMIT');
  } catch (err) {
    try { sql.exec('ROLLBACK'); } catch (ignore) {}
    throw err;
  }
};

exports.commit = function (mutator) {
  if (USE_JSON) {
    return withLock(function () {
      var db = read(true);
      var result = mutator(db);
      writeUnlocked(db);
      return result;
    });
  }
  var sql = openSql();
  sql.exec('BEGIN IMMEDIATE');
  try {
    var db = loadSql(sql);
    var result = mutator(db);
    writeUnlocked(db);
    sql.exec('COMMIT');
    return result;
  } catch (err) {
    try { sql.exec('ROLLBACK'); } catch (ignore) {}
    throw err;
  }
};

exports.close = function () {
  if (!sqlHandle) return;
  sqlHandle.close();
  sqlHandle = null;
};

exports.storageReport = function () {
  if (USE_JSON) return { engine: 'json' };
  return relational.counts(openSql());
};

exports.auditHistory = function (limit) {
  var cap = limit || 200;
  if (USE_JSON) return (exports.read().auditLog || []).slice(0, cap);
  return openSql().prepare('SELECT ts, action, details FROM audit ORDER BY id DESC LIMIT ?').all(cap);
};

exports.appendAudit = function (db, action, details) {
  if (!db.auditLog) db.auditLog = [];
  var entry = {
    ts: new Date().toISOString(),
    action: action,
    details: details || ''
  };
  db.auditLog.unshift(entry);
  if (db.auditLog.length > 5000) db.auditLog.length = 5000;
  if (!db._auditInserts) db._auditInserts = [];
  db._auditInserts.push(entry);
};
