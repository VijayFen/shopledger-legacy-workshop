var config = require('../config');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

exports.normalizeCode = function (code) {
  if (!code) return '';
  return String(code).trim().toUpperCase();
};

function asMap(book) {
  if (!book) return config.coupons || {};
  if (!Array.isArray(book)) return book;
  var map = {};
  book.forEach(function (c) {
    if (c && c.code) map[exports.normalizeCode(c.code)] = c;
  });
  return map;
}

exports.asMap = asMap;

exports.getCoupon = function (code, book) {
  var clean = exports.normalizeCode(code);
  if (!clean) return null;
  var c = asMap(book)[clean];
  if (!c || c.active === false) return null;
  return {
    code: clean,
    type: c.type,
    value: c.value,
    minOrder: c.minOrder || 0,
    maxDiscount: c.maxDiscount || null,
    description: c.description || ''
  };
};

exports.validate = function (code, subtotal, book) {
  var clean = exports.normalizeCode(code);
  if (!clean) return { valid: true, code: '', discount: 0 };

  var c = asMap(book)[clean];
  if (!c) {
    return { valid: false, error: 'Invalid coupon code: ' + clean };
  }
  if (c.active === false) {
    return { valid: false, error: 'Coupon ' + clean + ' has expired' };
  }
  if (c.minOrder && subtotal < c.minOrder) {
    return {
      valid: false,
      error: 'Coupon ' + clean + ' requires a minimum order subtotal of ₹' + c.minOrder
    };
  }

  var disc = exports.calculateDiscount(subtotal, clean, book);
  return {
    valid: true,
    code: clean,
    discount: disc,
    coupon: c
  };
};

exports.calculateDiscount = function (subtotal, code, book) {
  var c = exports.getCoupon(code, book);
  if (!c || subtotal <= 0) return 0;
  if (c.minOrder && subtotal < c.minOrder) return 0;

  var disc = 0;
  if (c.type === 'percent') {
    disc = (subtotal * c.value) / 100;
    if (c.maxDiscount && disc > c.maxDiscount) {
      disc = c.maxDiscount;
    }
  } else if (c.type === 'flat') {
    disc = Math.min(c.value, subtotal);
  }

  return round2(Math.min(disc, subtotal));
};

exports.listActive = function (book) {
  var result = [];
  var keys = Object.keys(asMap(book));
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var c = asMap(book)[k];
    if (c && c.active !== false) {
      result.push({
        code: k,
        type: c.type,
        value: c.value,
        minOrder: c.minOrder || 0,
        maxDiscount: c.maxDiscount || null,
        description: c.description || ''
      });
    }
  }
  return result;
};

exports.listAll = function (book) {
  return Object.keys(asMap(book)).map(function (k) {
    var c = asMap(book)[k];
    return {
      code: k,
      type: c.type,
      value: c.value,
      minOrder: c.minOrder || 0,
      maxDiscount: c.maxDiscount == null ? null : c.maxDiscount,
      active: c.active !== false,
      description: c.description || ''
    };
  });
};

exports.upsert = function (db, input) {
  var src = input || {};
  var code = exports.normalizeCode(src.code);
  if (!/^[A-Z0-9]{3,16}$/.test(code)) {
    return { ok: false, error: 'Coupon code must be 3 to 16 letters or numbers' };
  }
  var type = src.type === 'flat' ? 'flat' : 'percent';
  var value = Number(src.value);
  if (!isFinite(value) || value <= 0 || (type === 'percent' && value > 90)) {
    return { ok: false, error: 'Enter a discount up to 90%, or a flat rupee amount' };
  }
  var minOrder = src.minOrder === '' || src.minOrder == null ? 0 : Number(src.minOrder);
  if (!isFinite(minOrder) || minOrder < 0) return { ok: false, error: 'Minimum order must be zero or more' };
  var maxDiscount = src.maxDiscount === '' || src.maxDiscount == null ? null : Number(src.maxDiscount);
  if (maxDiscount != null && (!isFinite(maxDiscount) || maxDiscount <= 0)) {
    return { ok: false, error: 'Maximum discount must be empty or greater than zero' };
  }
  var row = {
    code: code,
    type: type,
    value: value,
    minOrder: minOrder,
    maxDiscount: maxDiscount,
    active: src.active !== false && src.active !== 'false',
    description: String(src.description || '').trim().slice(0, 140)
  };
  if (!db.coupons) db.coupons = [];
  var replaced = false;
  for (var i = 0; i < db.coupons.length; i++) {
    if (db.coupons[i].code === code) {
      db.coupons[i] = row;
      replaced = true;
    }
  }
  if (!replaced) db.coupons.push(row);
  return { ok: true, coupon: row };
};
