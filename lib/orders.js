var dates = require('./dates');
var inventory = require('./inventory');
var ledger = require('./ledger');

exports.add = function (db, orderData) {
  var order = {
    id: db.nextOrderId++,
    date: orderData.date || dates.today(),
    customer: orderData.customer || 'Walk-in',
    customerId: orderData.customerId || null,
    paymentMode: orderData.paymentMode || 'cash',
    status: orderData.status || 'completed',
    items: orderData.items || [],
    createdAt: orderData.createdAt || new Date().toISOString(),
    returnedTotal: 0,
    returnedTax: 0,
    coupon: orderData.coupon || '',
    customerPhone: orderData.customerPhone || '',
    customerGstin: orderData.customerGstin || '',
    subtotal: orderData.subtotal,
    discount: orderData.discount,
    tax: orderData.tax,
    total: orderData.total
  };

  db.orders.push(order);
  return order;
};

exports.get = function (db, id) {
  for (var i = 0; i < db.orders.length; i++) {
    if (db.orders[i].id == id) return db.orders[i];
  }
  return null;
};

// Added Aug 2021 (Rohit): cancel an order and release its inventory
exports.cancel = function (db, id, reason) {
  var order = exports.get(db, id);
  if (!order) return { ok: false, error: 'Order not found' };
  if (order.status === 'cancelled') {
    return { ok: false, error: 'Order #' + order.id + ' is already cancelled' };
  }

  order.status = 'cancelled';
  order.cancelledAt = dates.today();
  order.cancelledAtIso = new Date().toISOString();
  order.cancelReason = reason || 'Cancelled by operator';

  var remaining = (order.items || []).map(function (it) {
    return {
      id: it.id,
      qty: Number(it.qty || 0) - Number(it.returnedQty || 0)
    };
  }).filter(function (it) { return it.qty > 0; });
  inventory.release(db.products, remaining);

  var netTotal = Math.max(0, Number(order.total || 0) - Number(order.returnedTotal || 0));
  if (order.paymentMode === 'khata' && order.customerId) {
    ledger.reverseOrderDebit(db, order.customerId, netTotal);
  }

  return { ok: true, order: order };
};

// Lists orders with optional search, status, and date range filters (newest first)
exports.list = function (db, filters) {
  var opts = filters || {};
  var list = db.orders.slice();

  if (opts.status && opts.status !== 'all') {
    list = list.filter(function (o) {
      return (o.status || 'completed') === opts.status;
    });
  }

  if (opts.search) {
    var q = String(opts.search).toLowerCase().trim();
    list = list.filter(function (o) {
      var idMatch = String(o.id).indexOf(q) !== -1;
      var custMatch = String(o.customer || 'Walk-in').toLowerCase().indexOf(q) !== -1;
      var couponMatch = String(o.coupon || '').toLowerCase().indexOf(q) !== -1;
      return idMatch || custMatch || couponMatch;
    });
  }

  if (opts.from) {
    var fromKey = dates.toSortKey(opts.from);
    list = list.filter(function (o) {
      var key = dates.toSortKey(o.date);
      return key && key >= fromKey;
    });
  }

  if (opts.to) {
    var toKey = dates.toSortKey(opts.to);
    list = list.filter(function (o) {
      var key = dates.toSortKey(o.date);
      return key && key <= toKey;
    });
  }

  return list.sort(function (a, b) {
    var ka = dates.toSortKey(a.date);
    var kb = dates.toSortKey(b.date);
    if (ka === kb) return Number(b.id) - Number(a.id);
    return ka < kb ? 1 : -1;
  });
};
