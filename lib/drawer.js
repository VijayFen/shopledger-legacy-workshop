function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function marker(db) {
  var last = (db.drawerCloses || [])[0];
  return {
    last: last || null,
    orderId: last ? Number(last.throughOrderId || 0) : 0,
    settlementId: last ? Number(last.throughSettlementId || 0) : 0,
    returnId: last ? Number(last.throughReturnId || 0) : 0,
    openingFloat: last ? Number(last.counted || 0) : 0
  };
}

exports.preview = function (db) {
  var from = marker(db);
  var cashSales = 0;
  var upiSales = 0;
  var neftSales = 0;
  var cashOrders = 0;
  var cashRefunds = 0;
  var upiRefunds = 0;
  var neftRefunds = 0;
  (db.orders || []).forEach(function (o) {
    var mode = o.paymentMode;
    if (mode !== 'cash' && mode !== 'upi' && mode !== 'neft') return;
    if (Number(o.id) <= from.orderId) {
      if (o.status === 'cancelled' && from.last && o.cancelledAtIso && o.cancelledAtIso > from.last.closedAt) {
        var reversed = Math.max(0, Number(o.total || 0) - Number(o.returnedTotal || 0));
        if (mode === 'cash') cashRefunds += reversed;
        if (mode === 'upi') upiRefunds += reversed;
        if (mode === 'neft') neftRefunds += reversed;
      }
      return;
    }
    if (o.status === 'cancelled') return;
    if (mode === 'cash') { cashSales += Number(o.total || 0); cashOrders++; }
    if (mode === 'upi') upiSales += Number(o.total || 0);
    if (mode === 'neft') neftSales += Number(o.total || 0);
  });
  (db.returns || []).forEach(function (r) {
    if (Number(r.id) <= from.returnId) return;
    if (r.paymentMode === 'cash') cashRefunds += Number(r.total || 0);
    if (r.paymentMode === 'upi') upiRefunds += Number(r.total || 0);
    if (r.paymentMode === 'neft') neftRefunds += Number(r.total || 0);
  });
  var cashReceipts = 0;
  var upiReceipts = 0;
  var neftReceipts = 0;
  (db.settlements || []).forEach(function (s) {
    if (Number(s.id) <= from.settlementId) return;
    var mode = String(s.mode || '').toLowerCase();
    if (mode === 'cash') cashReceipts += Number(s.amount || 0);
    if (mode === 'upi') upiReceipts += Number(s.amount || 0);
    if (mode === 'neft') neftReceipts += Number(s.amount || 0);
  });
  var expected = round2(from.openingFloat + cashSales - cashRefunds + cashReceipts);
  var expectedUpi = round2(upiSales - upiRefunds + upiReceipts);
  var expectedNeft = round2(neftSales - neftRefunds + neftReceipts);
  return {
    openingFloat: round2(from.openingFloat),
    cashSales: round2(cashSales),
    cashRefunds: round2(cashRefunds),
    cashReceipts: round2(cashReceipts),
    upiSales: round2(upiSales),
    neftSales: round2(neftSales),
    expectedUpi: expectedUpi,
    expectedNeft: expectedNeft,
    expected: expected,
    cashOrders: cashOrders,
    lastClose: (db.drawerCloses || [])[0] || null
  };
};

exports.close = function (db, input) {
  var src = input || {};
  var counted = round2(Number(src.counted));
  var bankedUpi = src.bankedUpi === '' || src.bankedUpi == null ? 0 : round2(Number(src.bankedUpi));
  var bankedNeft = src.bankedNeft === '' || src.bankedNeft == null ? 0 : round2(Number(src.bankedNeft));
  if (!isFinite(counted) || counted < 0 || counted > 100000000) {
    return { ok: false, error: 'Counted cash must be zero or a rupee amount' };
  }
  if (!isFinite(bankedUpi) || bankedUpi < 0 || !isFinite(bankedNeft) || bankedNeft < 0) {
    return { ok: false, error: 'Banked UPI and NEFT must be zero or a rupee amount' };
  }
  var preview = exports.preview(db);
  var maxOrder = 0;
  (db.orders || []).forEach(function (o) { if (Number(o.id) > maxOrder) maxOrder = Number(o.id); });
  var maxSettle = 0;
  (db.settlements || []).forEach(function (s) { if (Number(s.id) > maxSettle) maxSettle = Number(s.id); });
  var maxReturn = 0;
  (db.returns || []).forEach(function (r) { if (Number(r.id) > maxReturn) maxReturn = Number(r.id); });

  var entry = {
    id: db.nextDrawerId++,
    closedAt: new Date().toISOString(),
    openingFloat: preview.openingFloat,
    cashSales: preview.cashSales,
    cashRefunds: preview.cashRefunds,
    cashReceipts: preview.cashReceipts,
    expected: preview.expected,
    expectedUpi: preview.expectedUpi,
    expectedNeft: preview.expectedNeft,
    counted: counted,
    bankedUpi: bankedUpi,
    bankedNeft: bankedNeft,
    variance: round2(counted - preview.expected),
    varianceUpi: round2(bankedUpi - preview.expectedUpi),
    varianceNeft: round2(bankedNeft - preview.expectedNeft),
    note: String(src.note || '').slice(0, 200),
    throughOrderId: maxOrder,
    throughSettlementId: maxSettle,
    throughReturnId: maxReturn
  };
  db.drawerCloses.unshift(entry);
  return { ok: true, close: entry };
};
