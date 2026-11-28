var express = require('express');
var store = require('../lib/store');
var auth = require('../lib/auth');

var router = express.Router();

router.get('/status', function (req, res) {
  res.json(auth.status(store.read(), req));
});

router.post('/setup', function (req, res, next) {
  try {
    var recoveryCode = store.commit(function (db) {
      var body = req.body || {};
      return auth.setup(db, body.pin, body.name);
    });
    res.status(201).json({ ok: true, recoveryCode: recoveryCode });
  } catch (err) { next(err); }
});

router.post('/backup', function (req, res, next) {
  try {
    var issued = store.commit(function (db) {
      return auth.issueBackup(db, req);
    });
    res.json(issued);
  } catch (err) { next(err); }
});

router.post('/recover', function (req, res, next) {
  try {
    var user = store.commit(function (db) {
      var body = req.body || {};
      return auth.recover(db, body.code, body.pin, body.name, req.ip);
    });
    res.json(user);
  } catch (err) { next(err); }
});

router.post('/recovery', function (req, res, next) {
  try {
    var recoveryCode = store.commit(function (db) {
      return auth.issueRecovery(db, req);
    });
    res.json({ recoveryCode: recoveryCode });
  } catch (err) { next(err); }
});

router.post('/login', function (req, res, next) {
  try {
    var id = store.commit(function (db) {
      var body = req.body || {};
      return auth.login(db, body.pin, req.ip, body.name);
    });
    res.setHeader('Set-Cookie', auth.cookie(id));
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/logout', function (req, res, next) {
  try {
    store.commit(function (db) {
      auth.logout(db, req);
    });
    res.setHeader('Set-Cookie', auth.clearCookie());
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/users', function (req, res, next) {
  try {
    var db = store.read();
    auth.requireOwner(db, req);
    res.json(auth.listUsers(db));
  } catch (err) { next(err); }
});

router.post('/users', function (req, res, next) {
  try {
    var user = store.commit(function (db) {
      return auth.addUser(db, req, req.body || {});
    });
    res.status(201).json(user);
  } catch (err) { next(err); }
});

router.post('/users/:id/reset-pin', function (req, res, next) {
  try {
    var user = store.commit(function (db) {
      return auth.resetPin(db, req, req.params.id, (req.body || {}).pin);
    });
    res.json(user);
  } catch (err) { next(err); }
});

module.exports = router;
