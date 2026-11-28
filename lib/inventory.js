var config = require('../config');

function find(products, id) {
  for (var i = 0; i < products.length; i++) {
    if (products[i].id == id) return products[i];
  }
  return null;
}

exports.find = find;

// Vikram (2021-06): sellable stock excludes units held for wholesale quotes
function getSellableStock(product) {
  if (!product) return 0;
  var reserved = Number(product.reserved || 0);
  return Math.max(0, Number(product.stock || 0) - reserved);
}

exports.getSellableStock = getSellableStock;

// returns {ok: true} or {ok: false, msg: '...'}
// Quantities are aggregated so two lines of the same SKU cannot oversell.
exports.check = function (products, items) {
  var needed = {};
  for (var i = 0; i < items.length; i++) {
    var id = String(items[i].id);
    needed[id] = (needed[id] || 0) + Number(items[i].qty || 0);
  }
  var ids = Object.keys(needed);
  for (var j = 0; j < ids.length; j++) {
    var p = find(products, ids[j]);
    if (!p) return { ok: false, msg: 'Unknown product ' + ids[j] };

    var sellable = getSellableStock(p);
    if (needed[ids[j]] > sellable) {
      return {
        ok: false,
        msg: p.name + ' only has ' + sellable + ' sellable (' + needed[ids[j]] + ' requested)'
      };
    }
  }
  return { ok: true };
};

// Deducts committed order quantities from physical stock
exports.reserve = function (products, items) {
  for (var i = 0; i < items.length; i++) {
    var p = find(products, items[i].id);
    if (p) {
      p.stock -= Number(items[i].qty);
    }
  }
};

// Puts committed sale quantities back on the shelf.
// Order lines store product id on `id` (reserve deducts `stock`, not `reserved`).
exports.release = function (products, items) {
  for (var i = 0; i < items.length; i++) {
    var line = items[i];
    var p = find(products, line.id != null ? line.id : line.productId);
    if (!p) continue;
    var qty = Number(line.qty || 0);
    if (qty > 0) p.stock = Number(p.stock || 0) + qty;
  }
};

exports.receive = function (products, id, delta) {
  var p = find(products, id);
  if (!p) return { ok: false, msg: 'Unknown product' };
  var n = Number(delta);
  if (!isFinite(n) || n === 0 || Math.round(n) !== n) {
    return { ok: false, msg: 'Stock change must be a non-zero whole number' };
  }
  var next = Number(p.stock || 0) + n;
  if (next < 0) return { ok: false, msg: 'Physical stock cannot go below zero' };
  if (next < Number(p.reserved || 0)) {
    return { ok: false, msg: 'Physical stock cannot drop below units held in reserve' };
  }
  p.stock = next;
  return { ok: true, product: p };
};

exports.setReserved = function (products, id, reserved) {
  var p = find(products, id);
  if (!p) return { ok: false, msg: 'Unknown product' };
  var n = Number(reserved);
  if (!isFinite(n) || n < 0 || Math.round(n) !== n) {
    return { ok: false, msg: 'Reserved hold must be a whole number of zero or more' };
  }
  if (n > Number(p.stock || 0)) {
    return { ok: false, msg: 'Reserved hold cannot exceed physical stock (' + p.stock + ')' };
  }
  p.reserved = n;
  return { ok: true, product: p };
};

exports.summarize = function (products) {
  var totalSkus = products.length;
  var outOfStockCount = 0;
  var lowStockCount = 0;
  var totalValuation = 0;

  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    var sellable = getSellableStock(p);
    var reorder = p.reorderLevel || config.inventory.defaultReorderLevel;

    totalValuation += Number(p.stock || 0) * Number(p.price || 0);
    if (sellable === 0) {
      outOfStockCount++;
    } else if (sellable <= reorder) {
      lowStockCount++;
    }
  }

  return {
    totalSkus: totalSkus,
    outOfStockCount: outOfStockCount,
    lowStockCount: lowStockCount,
    totalValuation: Math.round(totalValuation * 100) / 100
  };
};
