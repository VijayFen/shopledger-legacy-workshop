var config = require('../config');

var PLACEHOLDER_GSTIN = '27AAAAA0000A1Z5';

exports.view = function (db) {
  var over = db.shop || {};
  var gstin = over.gstin != null && over.gstin !== '' ? over.gstin : config.shop.gstin;
  return {
    name: over.name || config.shop.name,
    tagline: over.tagline || config.shop.tagline,
    address: over.address || config.shop.address,
    phone: over.phone || config.shop.phone,
    gstin: gstin,
    stateCode: over.stateCode || config.shop.stateCode,
    gstinIsPlaceholder: !gstin || gstin === PLACEHOLDER_GSTIN,
    hasLogo: !!(over.logoBase64)
  };
};

exports.save = function (db, input) {
  var src = input || {};
  var name = String(src.name || '').trim();
  var address = String(src.address || '').trim();
  var phone = String(src.phone || '').trim();
  var gstin = String(src.gstin || '').trim().toUpperCase();
  var stateCode = String(src.stateCode || '').trim();
  if (!name || name.length > 80) return { ok: false, error: 'Shop name is required' };
  if (!address || address.length > 160) return { ok: false, error: 'Shop address is required' };
  if (phone.length > 24) return { ok: false, error: 'Phone is too long' };
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    return { ok: false, error: 'Enter the shop GSTIN in the 15-character format' };
  }
  if (gstin === PLACEHOLDER_GSTIN) {
    return { ok: false, error: 'That GSTIN is the sample placeholder. Enter the GSTIN printed on the shop certificate.' };
  }
  var previous = db.shop || {};
  db.shop = {
    name: name,
    address: address,
    phone: phone,
    gstin: gstin,
    stateCode: stateCode || config.shop.stateCode,
    logoBase64: previous.logoBase64 || '',
    logoMime: previous.logoMime || ''
  };
  return { ok: true, shop: exports.view(db) };
};
