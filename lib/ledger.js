var dates = require('./dates');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function findCustomer(db, id) {
  if (!id || !db.customers) return null;
  for (var i = 0; i < db.customers.length; i++) {
    if (db.customers[i].id == id) return db.customers[i];
  }
  return null;
}

exports.findCustomer = findCustomer;

exports.listCustomers = function (db) {
  return (db.customers || []).map(function (c) {
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      type: c.type || 'Retail',
      gstin: c.gstin || '',
      creditLimit: c.creditLimit || 5000,
      openingBalance: c.openingBalance || 0,
      totalBilled: c.totalBilled || 0,
      totalSettled: c.totalSettled || 0,
      balance: round2(Number(c.openingBalance || 0) + Number(c.totalBilled || 0) - Number(c.totalSettled || 0))
    };
  });
};

// Called when an order is placed with paymentMode === 'khata'
exports.chargeOrderToKhata = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer account not found for Khata billing' };

  var currentBalance = round2(Number(c.openingBalance || 0) + Number(c.totalBilled || 0) - Number(c.totalSettled || 0));
  var projected = round2(currentBalance + Number(orderTotal));

  if (Number(c.creditLimit) >= 0 && projected > Number(c.creditLimit)) {
    return {
      ok: false,
      error: 'Khata credit limit exceeded for ' + c.name + ' (Limit: ₹' + c.creditLimit + ', Projected: ₹' + projected.toFixed(2) + ')'
    };
  }

  c.totalBilled = round2(Number(c.totalBilled || 0) + Number(orderTotal));
  c.balance = round2(Number(c.openingBalance || 0) + c.totalBilled - Number(c.totalSettled || 0));
  return { ok: true, customer: c };
};

exports.reverseOrderDebit = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return;
  c.totalBilled = Math.max(0, round2(Number(c.totalBilled || 0) - Number(orderTotal)));
  c.balance = round2(Number(c.openingBalance || 0) + c.totalBilled - Number(c.totalSettled || 0));
};

// Records a customer payment settling their outstanding Khata balance
exports.recordSettlement = function (db, customerId, amount, mode, note) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer not found' };

  var amt = round2(Number(amount));
  if (!isFinite(amt) || amt <= 0 || amt > 10000000) {
    return { ok: false, error: 'Settlement amount must be a number greater than zero' };
  }

  c.totalSettled = round2(Number(c.totalSettled || 0) + amt);
  c.balance = round2(Number(c.openingBalance || 0) + Number(c.totalBilled || 0) - c.totalSettled);

  var entry = {
    id: db.nextSettlementId++,
    customerId: c.id,
    customerName: c.name,
    date: dates.today(),
    amount: amt,
    mode: mode || 'upi',
    note: String(note || 'Khata settlement').slice(0, 200)
  };

  if (!db.settlements) db.settlements = [];
  db.settlements.unshift(entry);

  return {
    ok: true,
    settlement: entry,
    customer: c
  };
};

function nextCustomerId(db) {
  var max = 0;
  (db.customers || []).forEach(function (c) {
    if (Number(c.id) > max) max = Number(c.id);
  });
  return max + 1;
}

exports.addCustomer = function (db, data) {
  var src = data || {};
  var name = String(src.name || '').trim();
  if (!name || name.length > 80) {
    return { ok: false, error: 'Customer name is required (80 characters max)' };
  }
  var type = src.type === 'Wholesale' ? 'Wholesale' : 'Retail';
  var phone = String(src.phone || '').trim();
  if (phone.length > 20) return { ok: false, error: 'Phone is too long' };
  var gstin = String(src.gstin || '').trim().toUpperCase();
  if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    return { ok: false, error: 'GSTIN format looks wrong' };
  }
  var credit = src.creditLimit === '' || src.creditLimit == null
    ? (type === 'Wholesale' ? 15000 : 5000)
    : Number(src.creditLimit);
  if (!isFinite(credit) || credit < 0 || credit > 10000000) {
    return { ok: false, error: 'Credit limit must be zero or a positive amount' };
  }
  var opening = src.openingBalance === '' || src.openingBalance == null ? 0 : Number(src.openingBalance);
  if (!isFinite(opening) || opening < 0 || opening > 10000000) {
    return { ok: false, error: 'Opening balance must be zero or a positive amount' };
  }

  if (!db.customers) db.customers = [];
  var customer = {
    id: nextCustomerId(db),
    name: name,
    phone: phone,
    type: type,
    gstin: gstin,
    creditLimit: round2(credit),
    openingBalance: round2(opening),
    totalBilled: 0,
    totalSettled: 0,
    balance: round2(opening)
  };
  db.customers.push(customer);
  return { ok: true, customer: customer };
};
