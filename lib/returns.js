var dates = require('./dates');
var inventory = require('./inventory');
var ledger = require('./ledger');
var orders = require('./orders');
var pricing = require('./pricing');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

exports.record = function (db, orderId, input) {
  var order = orders.get(db, orderId);
  if (!order) return { ok: false, error: 'Order not found' };
  if (order.status === 'cancelled' || order.status === 'returned') {
    return { ok: false, error: 'This order can no longer be returned' };
  }
  var requested = (input && input.items) || [];
  if (!requested.length) return { ok: false, error: 'Choose at least one unit to return' };

  var returnLines = [];
  for (var i = 0; i < requested.length; i++) {
    var wantId = requested[i].id;
    var qty = Number(requested[i].qty);
    if (!qty) continue;
    if (!/^\d+$/.test(String(requested[i].qty)) || qty < 1) {
      return { ok: false, error: 'Return quantity must be a whole number' };
    }
    var line = null;
    for (var j = 0; j < order.items.length; j++) {
      if (order.items[j].id == wantId) line = order.items[j];
    }
    if (!line) return { ok: false, error: 'That product is not on this bill' };
    var left = Number(line.qty) - Number(line.returnedQty || 0);
    if (qty > left) return { ok: false, error: line.name + ' only has ' + left + ' left to return' };
    line.returnedQty = Number(line.returnedQty || 0) + qty;
    returnLines.push({
      id: line.id,
      sku: line.sku,
      name: line.name,
      hsn: line.hsn,
      gstRate: line.gstRate,
      price: line.price,
      qty: qty
    });
  }
  if (!returnLines.length) return { ok: false, error: 'Choose at least one unit to return' };

  var originalSub = pricing.subtotal(order.items);
  var returnSub = pricing.subtotal(returnLines);
  var share = originalSub > 0 ? returnSub / originalSub : 0;
  var discountShare = round2(Number(order.discount || 0) * share);
  var totals = pricing.computeTotals(returnLines, '', {
    useStoredDiscount: true,
    storedDiscount: discountShare
  });

  inventory.release(db.products, returnLines);
  if (order.paymentMode === 'khata' && order.customerId) {
    ledger.reverseOrderDebit(db, order.customerId, totals.total);
  }

  order.returnedTotal = round2(Number(order.returnedTotal || 0) + totals.total);
  order.returnedTax = round2(Number(order.returnedTax || 0) + totals.tax);

  var fully = order.items.every(function (it) {
    return Number(it.returnedQty || 0) >= Number(it.qty);
  });
  if (fully) order.status = 'returned';

  var entry = {
    id: db.nextReturnId++,
    orderId: order.id,
    date: dates.today(),
    createdAt: new Date().toISOString(),
    customer: order.customer,
    paymentMode: order.paymentMode,
    items: returnLines,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total,
    note: String((input && input.note) || '').slice(0, 200)
  };
  db.returns.unshift(entry);
  return { ok: true, returnNote: entry, order: order };
};
