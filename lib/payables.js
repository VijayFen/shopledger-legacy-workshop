function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function supplierById(db, id) {
  var rows = db.suppliers || [];
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].id === Number(id)) return rows[i];
  }
  return null;
}

exports.summary = function (db) {
  var due = {};
  (db.suppliers || []).forEach(function (s) {
    due[s.id] = { id: s.id, name: s.name, gstin: s.gstin || '', purchased: 0, paid: 0, balance: 0 };
  });
  (db.purchases || []).forEach(function (p) {
    if (!due[p.supplierId]) {
      due[p.supplierId] = { id: p.supplierId, name: p.supplier, gstin: p.supplierGstin || '', purchased: 0, paid: 0, balance: 0 };
    }
    due[p.supplierId].purchased = round2(due[p.supplierId].purchased + Number(p.total || 0));
  });
  (db.supplierPayments || []).forEach(function (p) {
    if (!due[p.supplierId]) return;
    due[p.supplierId].paid = round2(due[p.supplierId].paid + Number(p.amount || 0));
  });
  return Object.keys(due).map(function (id) {
    var row = due[id];
    row.balance = round2(row.purchased - row.paid);
    return row;
  });
};

exports.pay = function (db, input) {
  var src = input || {};
  var supplier = supplierById(db, src.supplierId);
  if (!supplier) return { ok: false, error: 'Choose a supplier' };
  var amount = round2(Number(src.amount));
  if (!isFinite(amount) || amount <= 0 || amount > 100000000) {
    return { ok: false, error: 'Payment amount must be a rupee value' };
  }
  var mode = String(src.mode || 'neft').toLowerCase();
  if (mode !== 'cash' && mode !== 'upi' && mode !== 'neft') {
    return { ok: false, error: 'Payment mode must be cash, upi, or neft' };
  }
  var payment = {
    id: db.nextPaymentId || 1,
    supplierId: supplier.id,
    supplier: supplier.name,
    amount: amount,
    mode: mode,
    reference: String(src.reference || '').trim().slice(0, 40),
    note: String(src.note || '').trim().slice(0, 160),
    date: String(src.date || '').trim().slice(0, 20),
    createdAt: new Date().toISOString(),
    bankLineId: null
  };
  db.nextPaymentId = payment.id + 1;
  if (!db.supplierPayments) db.supplierPayments = [];
  db.supplierPayments.unshift(payment);
  return { ok: true, payment: payment };
};

function parseCsv(text) {
  var lines = String(text || '').split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
  var rows = [];
  lines.forEach(function (line) {
    var cells = line.split(',').map(function (cell) { return cell.trim().replace(/^"|"$/g, ''); });
    if (!cells.length) return;
    if (/^date$/i.test(cells[0])) return;
    var amount = Number(String(cells[1] || '').replace(/,/g, ''));
    if (!isFinite(amount)) return;
    rows.push({
      date: cells[0] || '',
      amount: round2(Math.abs(amount)),
      narration: cells[2] || '',
      reference: cells[3] || ''
    });
  });
  return rows;
}

exports.importStatement = function (db, text) {
  var parsed = parseCsv(text);
  if (!parsed.length) return { ok: false, error: 'Paste a statement with date, amount, narration, reference' };
  if (parsed.length > 500) return { ok: false, error: 'A statement can hold 500 lines at a time' };
  if (!db.bankLines) db.bankLines = [];
  var added = [];
  parsed.forEach(function (row) {
    var line = {
      id: db.nextBankId || 1,
      date: String(row.date).slice(0, 20),
      amount: row.amount,
      narration: String(row.narration).slice(0, 180),
      reference: String(row.reference).slice(0, 40),
      matchedKind: '',
      matchedId: null
    };
    db.nextBankId = line.id + 1;
    db.bankLines.unshift(line);
    added.push(line);
  });
  return { ok: true, lines: added };
};

function textHits(line, reference) {
  if (!reference) return false;
  var hay = (line.narration + ' ' + line.reference).toLowerCase();
  return hay.indexOf(String(reference).toLowerCase()) !== -1;
}

exports.match = function (db) {
  var lines = db.bankLines || [];
  var payments = db.supplierPayments || [];
  var settlements = db.settlements || [];
  var matched = 0;
  lines.forEach(function (line) {
    if (line.matchedId) return;
    var candidates = [];
    payments.forEach(function (payment) {
      if (payment.bankLineId) return;
      if (round2(payment.amount) !== line.amount) return;
      if (payment.mode === 'cash') return;
      candidates.push({ kind: 'supplier', row: payment, hit: textHits(line, payment.reference) });
    });
    settlements.forEach(function (settlement) {
      if (settlement.bankLineId) return;
      var mode = String(settlement.mode || '').toLowerCase();
      if (mode === 'cash') return;
      if (round2(settlement.amount) !== line.amount) return;
      candidates.push({ kind: 'khata', row: settlement, hit: textHits(line, settlement.reference || settlement.note) });
    });
    var chosen = null;
    var hits = candidates.filter(function (c) { return c.hit; });
    if (hits.length === 1) chosen = hits[0];
    else if (candidates.length === 1 && !candidates[0].row.reference) chosen = candidates[0];
    if (!chosen) return;
    line.matchedKind = chosen.kind;
    line.matchedId = chosen.row.id;
    chosen.row.bankLineId = line.id;
    matched++;
  });
  return { ok: true, matched: matched, unmatched: lines.filter(function (line) { return !line.matchedId; }).length };
};
