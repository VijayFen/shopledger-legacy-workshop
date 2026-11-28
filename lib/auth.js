var crypto = require('crypto');
var store = require('./store');

var fails = {};

function fail(status, message) {
  var err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32).toString('hex');
}

function readCookie(req) {
  var raw = req.headers.cookie || '';
  var parts = raw.split(';');
  for (var i = 0; i < parts.length; i++) {
    var bit = parts[i].trim();
    if (bit.indexOf('sl_session=') === 0) {
      return decodeURIComponent(bit.slice('sl_session='.length));
    }
  }
  return '';
}

function usersOf(db) {
  if (!db.users) db.users = [];
  if (!db.users.length && db.auth && db.auth.pinHash) {
    db.users.push({
      id: 1,
      name: 'Owner',
      role: 'owner',
      salt: db.auth.salt,
      pinHash: db.auth.pinHash,
      active: true
    });
    db.nextUserId = 2;
  }
  return db.users;
}

function pinsMatch(user, pin) {
  var given = hashPin(String(pin || ''), user.salt);
  var left = Buffer.from(given, 'hex');
  var right = Buffer.from(user.pinHash, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function sessionFor(db, token) {
  if (!token) return null;
  var sessions = db.sessions || [];
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].id === token) return sessions[i];
  }
  return null;
}

exports.actor = function (db, req) {
  var session = sessionFor(db, readCookie(req));
  if (!session) return null;
  var users = usersOf(db);
  for (var i = 0; i < users.length; i++) {
    if (users[i].id === session.userId && users[i].active !== false) return users[i];
  }
  return null;
};

exports.requireOwner = function (db, req) {
  var user = exports.actor(db, req);
  if (!user || user.role !== 'owner') throw fail(403, 'Only an owner can do that');
  return user;
};

exports.listUsers = function (db) {
  return usersOf(db).filter(function (u) { return u.active !== false; }).map(function (u) {
    return { id: u.id, name: u.name, role: u.role };
  });
};

exports.cookie = function (id) {
  return 'sl_session=' + id + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200';
};

exports.clearCookie = function () {
  return 'sl_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
};

exports.status = function (db, req) {
  var users = usersOf(db).filter(function (u) { return u.active !== false; });
  var actor = exports.actor(db, req);
  return {
    setupRequired: users.length === 0,
    authenticated: !!actor,
    user: actor ? { id: actor.id, name: actor.name, role: actor.role } : null
  };
};

function recoveryCode() {
  var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var out = '';
  for (var i = 0; i < 10; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}

function storeRecovery(db, code) {
  var salt = crypto.randomBytes(16).toString('hex');
  db.recovery = { salt: salt, codeHash: hashPin(code, salt) };
}

exports.setup = function (db, pin, name) {
  var users = usersOf(db).filter(function (u) { return u.active !== false; });
  if (users.length) throw fail(409, 'Staff accounts already exist');
  if (!/^\d{4,8}$/.test(String(pin || ''))) throw fail(400, 'Choose a PIN of 4 to 8 digits');
  var ownerName = String(name || 'Owner').trim() || 'Owner';
  if (ownerName.length > 40) throw fail(400, 'Name is too long');
  var salt = crypto.randomBytes(16).toString('hex');
  var pinHash = hashPin(pin, salt);
  db.users = [{ id: 1, name: ownerName, role: 'owner', salt: salt, pinHash: pinHash, active: true }];
  db.nextUserId = 2;
  db.auth = { salt: salt, pinHash: pinHash };
  db.sessions = [];
  var code = recoveryCode();
  storeRecovery(db, code);
  return code;
};

exports.login = function (db, pin, ip, name) {
  var users = usersOf(db).filter(function (u) { return u.active !== false; });
  if (!users.length) throw fail(400, 'Set the owner PIN first');
  var key = ip || 'local';
  var stamp = fails[key];
  if (stamp && stamp.count >= 8 && Date.now() - stamp.at < 60000) {
    throw fail(429, 'Too many PIN attempts. Wait a minute.');
  }
  var named = String(name || '').trim().toLowerCase();
  var pool = named ? users.filter(function (u) { return u.name.toLowerCase() === named; }) : users;
  var hits = pool.filter(function (u) { return pinsMatch(u, pin); });
  if (!hits.length) {
    fails[key] = { count: stamp && Date.now() - stamp.at < 60000 ? stamp.count + 1 : 1, at: Date.now() };
    throw fail(401, 'Wrong name or PIN');
  }
  if (hits.length > 1) throw fail(400, 'Enter the staff name. More than one PIN matches.');
  fails[key] = { count: 0, at: Date.now() };
  var user = hits[0];
  var id = crypto.randomBytes(24).toString('hex');
  if (!db.sessions) db.sessions = [];
  db.sessions.unshift({
    id: id,
    userId: user.id,
    name: user.name,
    role: user.role,
    created: new Date().toISOString()
  });
  if (db.sessions.length > 30) db.sessions.length = 30;
  return id;
};

exports.addUser = function (db, req, input) {
  exports.requireOwner(db, req);
  var src = input || {};
  var name = String(src.name || '').trim();
  if (!name || name.length > 40) throw fail(400, 'Staff name is required');
  var role = src.role === 'owner' ? 'owner' : 'cashier';
  if (!/^\d{4,8}$/.test(String(src.pin || ''))) throw fail(400, 'Choose a PIN of 4 to 8 digits');
  var users = usersOf(db);
  for (var i = 0; i < users.length; i++) {
    if (users[i].active !== false && users[i].name.toLowerCase() === name.toLowerCase()) {
      throw fail(409, 'That staff name is already in use');
    }
  }
  var salt = crypto.randomBytes(16).toString('hex');
  var user = {
    id: db.nextUserId || (users.length + 1),
    name: name,
    role: role,
    salt: salt,
    pinHash: hashPin(src.pin, salt),
    active: true
  };
  db.nextUserId = user.id + 1;
  users.push(user);
  return { id: user.id, name: user.name, role: user.role };
};

exports.resetPin = function (db, req, userId, pin) {
  exports.requireOwner(db, req);
  if (!/^\d{4,8}$/.test(String(pin || ''))) throw fail(400, 'Choose a PIN of 4 to 8 digits');
  var users = usersOf(db);
  var user = null;
  for (var i = 0; i < users.length; i++) {
    if (users[i].id === Number(userId) && users[i].active !== false) user = users[i];
  }
  if (!user) throw fail(404, 'Staff member not found');
  user.salt = crypto.randomBytes(16).toString('hex');
  user.pinHash = hashPin(pin, user.salt);
  if (user.role === 'owner') db.auth = { salt: user.salt, pinHash: user.pinHash };
  db.sessions = (db.sessions || []).filter(function (s) { return s.userId !== user.id; });
  return { id: user.id, name: user.name };
};

exports.issueRecovery = function (db, req) {
  exports.requireOwner(db, req);
  var code = recoveryCode();
  storeRecovery(db, code);
  return code;
};

exports.issueBackup = function (db, req) {
  exports.requireOwner(db, req);
  var code = recoveryCode();
  var salt = crypto.randomBytes(16).toString('hex');
  db.backup = {
    salt: salt,
    codeHash: hashPin(code, salt),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    used: false
  };
  return { code: code, expiresAt: db.backup.expiresAt };
};

exports.recover = function (db, code, pin, name, ip) {
  var key = 'recover:' + (ip || 'local');
  var stamp = fails[key];
  if (stamp && stamp.count >= 8 && Date.now() - stamp.at < 60000) {
    throw fail(429, 'Too many recovery attempts. Wait a minute.');
  }
  var backup = db.backup;
  var backupMatch = !!(backup && backup.codeHash && pinsMatch({ salt: backup.salt, pinHash: backup.codeHash }, code));
  if (backupMatch) {
    if (backup.used) throw fail(400, 'That backup code was already used');
    if (backup.expiresAt && new Date(backup.expiresAt).getTime() < Date.now()) {
      throw fail(400, 'That backup code has expired. Sign in and print a new one.');
    }
  }
  var recoveryMatch = !!(db.recovery && db.recovery.codeHash && pinsMatch({ salt: db.recovery.salt, pinHash: db.recovery.codeHash }, code));
  if (!backupMatch && !recoveryMatch) {
    if (!db.recovery && !backup) {
      throw fail(400, 'No recovery code is saved. An owner who can still sign in can print a one-time backup from the Shop tab.');
    }
    fails[key] = { count: stamp && Date.now() - stamp.at < 60000 ? stamp.count + 1 : 1, at: Date.now() };
    throw fail(401, 'Recovery code does not match');
  }
  if (!/^\d{4,8}$/.test(String(pin || ''))) throw fail(400, 'Choose a PIN of 4 to 8 digits');
  var owners = usersOf(db).filter(function (u) { return u.active !== false && u.role === 'owner'; });
  var named = String(name || '').trim().toLowerCase();
  if (named) owners = owners.filter(function (u) { return u.name.toLowerCase() === named; });
  if (!owners.length) throw fail(404, 'Owner account not found');
  if (owners.length > 1) throw fail(400, 'Enter the owner name. More than one owner exists.');
  var user = owners[0];
  user.salt = crypto.randomBytes(16).toString('hex');
  user.pinHash = hashPin(pin, user.salt);
  db.auth = { salt: user.salt, pinHash: user.pinHash };
  if (backupMatch) db.backup.used = true;
  db.sessions = [];
  fails[key] = { count: 0, at: Date.now() };
  return { id: user.id, name: user.name };
};

exports.logout = function (db, req) {
  var token = readCookie(req);
  db.sessions = (db.sessions || []).filter(function (s) { return s.id !== token; });
};

function allowed(db, req) {
  return !!exports.actor(db, req);
}

exports.guard = function (req, res, next) {
  var db = store.read();
  if (!allowed(db, req)) {
    var setupRequired = usersOf(db).filter(function (u) { return u.active !== false; }).length === 0;
    return res.status(401).json({
      error: setupRequired ? 'Set a counter PIN first' : 'Sign in required',
      setupRequired: setupRequired
    });
  }
  next();
};

exports.guardPage = function (req, res, next) {
  var db = store.read();
  if (!allowed(db, req)) return res.status(401).type('html').send('<p>Sign in at the ShopLedger counter, then open this invoice again.</p>');
  next();
};
