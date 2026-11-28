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

function cellsOf(line) {
  return String(line).split(/,|\t/).map(function (cell) { return cell.trim().replace(/^"|"$/g, ''); });
}

function columnIndex(header, names) {
  var lower = header.map(function (cell) { return cell.toLowerCase(); });
  for (var i = 0; i < lower.length; i++) {
    for (var n = 0; n < names.length; n++) {
      if (lower[i].indexOf(names[n]) !== -1) return i;
    }
  }
  return -1;
}

function parseCsv(text) {
  var lines = String(text || '').split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
  if (!lines.length) return [];
  var first = cellsOf(lines[0]);
  var dateCol = columnIndex(first, ['date']);
  var withdrawalCol = columnIndex(first, ['withdrawal', 'debit']);
  var depositCol = columnIndex(first, ['deposit', 'credit']);
  var narrationCol = columnIndex(first, ['narration', 'description', 'particular']);
  var refCol = columnIndex(first, ['ref', 'cheque', 'chq', 'utr']);
  var bankStyle = dateCol !== -1 && (withdrawalCol !== -1 || depositCol !== -1);
  var rows = [];
  var start = bankStyle || /^date$/i.test(first[0]) ? 1 : 0;
  if (!bankStyle && /^date$/i.test(first[0])) {
    dateCol = 0;
    narrationCol = columnIndex(first, ['narration', 'description']) === -1 ? 2 : columnIndex(first, ['narration', 'description']);
    refCol = 3;
  }
  for (var i = start; i < lines.length; i++) {
    var cells = cellsOf(lines[i]);
    var amount = 0;
    var date = '';
    var narration = '';
    var reference = '';
    if (bankStyle) {
      date = cells[dateCol] || '';
      var deposit = depositCol === -1 ? 0 : Number(String(cells[depositCol] || '').replace(/,/g, ''));
      var withdrawal = withdrawalCol === -1 ? 0 : Number(String(cells[withdrawalCol] || '').replace(/,/g, ''));
      amount = deposit > 0 ? deposit : withdrawal;
      narration = narrationCol === -1 ? '' : (cells[narrationCol] || '');
      reference = refCol === -1 ? '' : (cells[refCol] || '');
    } else {
      date = cells[0] || '';
      amount = Number(String(cells[1] || '').replace(/,/g, ''));
      narration = cells[2] || '';
      reference = cells[3] || '';
    }
    if (!isFinite(amount) || amount === 0) continue;
    rows.push({ date: date, amount: round2(Math.abs(amount)), narration: narration, reference: reference });
  }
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

function sumApplied(db, pred) {
  var total = 0;
  (db.bankApplications || []).forEach(function (row) {
    if (pred(row)) total = round2(total + Number(row.amount || 0));
  });
  return total;
}

function remainingOf(amount, applied) {
  return round2(Math.max(0, Number(amount || 0) - applied));
}

exports.view = function (db) {
  var suppliers = exports.summary(db);
  var payments = (db.supplierPayments || []).map(function (payment) {
    var banked = sumApplied(db, function (row) { return row.kind === 'supplier' && row.targetId === payment.id; });
    return { id: payment.id, supplier: payment.supplier, amount: payment.amount, mode: payment.mode, reference: payment.reference, banked: banked, remaining: remainingOf(payment.amount, banked) };
  });
  var receipts = (db.settlements || []).map(function (settlement) {
    var banked = sumApplied(db, function (row) { return row.kind === 'khata' && row.targetId === settlement.id; });
    return { id: settlement.id, customerName: settlement.customerName, amount: settlement.amount, mode: settlement.mode, note: settlement.note, banked: banked, remaining: remainingOf(settlement.amount, banked) };
  });
  var bankLines = (db.bankLines || []).map(function (line) {
    var applied = sumApplied(db, function (row) { return row.bankLineId === line.id; });
    return { id: line.id, date: line.date, amount: line.amount, narration: line.narration, reference: line.reference, applied: applied, remaining: remainingOf(line.amount, applied) };
  });
  return { suppliers: suppliers, payments: payments, receipts: receipts, bankLines: bankLines };
};

exports.match = function (db) {
  if (!db.bankApplications) db.bankApplications = [];
  var lines = db.bankLines || [];
  var payments = db.supplierPayments || [];
  var settlements = db.settlements || [];
  var matched = 0;
  lines.forEach(function (line) {
    var guard = 0;
    while (guard < 20) {
      guard++;
      var lineLeft = remainingOf(line.amount, sumApplied(db, function (row) { return row.bankLineId === line.id; }));
      if (lineLeft <= 0) break;
      var candidates = [];
      payments.forEach(function (payment) {
        if (payment.mode === 'cash') return;
        var left = remainingOf(payment.amount, sumApplied(db, function (row) { return row.kind === 'supplier' && row.targetId === payment.id; }));
        if (left <= 0) return;
        candidates.push({ kind: 'supplier', row: payment, left: left, hit: textHits(line, payment.reference) });
      });
      settlements.forEach(function (settlement) {
        var mode = String(settlement.mode || '').toLowerCase();
        if (mode === 'cash') return;
        var left = remainingOf(settlement.amount, sumApplied(db, function (row) { return row.kind === 'khata' && row.targetId === settlement.id; }));
        if (left <= 0) return;
        candidates.push({ kind: 'khata', row: settlement, left: left, hit: textHits(line, settlement.reference || settlement.note) });
      });
      var hits = candidates.filter(function (c) { return c.hit; });
      var chosen = null;
      if (hits.length === 1) chosen = hits[0];
      else if (candidates.length === 1 && !candidates[0].row.reference) chosen = candidates[0];
      if (!chosen) break;
      var amount = round2(Math.min(lineLeft, chosen.left));
      db.bankApplications.push({
        id: db.nextApplicationId || 1,
        bankLineId: line.id,
        kind: chosen.kind,
        targetId: chosen.row.id,
        amount: amount
      });
      db.nextApplicationId = (db.nextApplicationId || 1) + 1;
      matched++;
      if (hits.length !== 1 && candidates.length !== 1) break;
    }
  });
  var unmatched = lines.filter(function (line) {
    return remainingOf(line.amount, sumApplied(db, function (row) { return row.bankLineId === line.id; })) > 0;
  }).length;
  return { ok: true, matched: matched, unmatched: unmatched };
};
