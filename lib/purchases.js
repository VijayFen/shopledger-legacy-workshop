var dates = require('./dates');
var inventory = require('./inventory');
var tax = require('./tax');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

exports.add = function (db, input) {
  var src = input || {};
  var supplier = String(src.supplier || '').trim();
  if (!supplier || supplier.length > 80) return { ok: false, error: 'Supplier name is required' };
  var lines = src.items || [];
  if (!lines.length) return { ok: false, error: 'Add at least one product to the purchase' };

  if (!db.suppliers) db.suppliers = [];
  var supplierRow = null;
  for (var s = 0; s < db.suppliers.length; s++) {
    if (db.suppliers[s].name.toLowerCase() === supplier.toLowerCase()) supplierRow = db.suppliers[s];
  }
  if (!supplierRow) {
    supplierRow = {
      id: db.nextSupplierId || (db.suppliers.length + 1),
      name: supplier,
      gstin: String(src.gstin || '').trim().toUpperCase()
    };
    db.nextSupplierId = supplierRow.id + 1;
    db.suppliers.push(supplierRow);
  }

  var stored = [];
  var total = 0;
  var taxableTotal = 0;
  var inputTax = 0;
  for (var i = 0; i < lines.length; i++) {
    var product = inventory.find(db.products, lines[i].id);
    if (!product) return { ok: false, error: 'Unknown product ' + lines[i].id };
    if (!/^\d+$/.test(String(lines[i].qty)) || Number(lines[i].qty) < 1 || Number(lines[i].qty) > 100000) {
      return { ok: false, error: 'Quantity for ' + product.name + ' must be a whole number' };
    }
    var cost = Number(lines[i].cost);
    if (!isFinite(cost) || cost < 0 || cost > 10000000) {
      return { ok: false, error: 'Cost for ' + product.name + ' must be zero or a price' };
    }
    var qty = Number(lines[i].qty);
    var received = inventory.receive(db.products, product.id, qty);
    if (!received.ok) return { ok: false, error: received.msg };
    var rate = tax.getRateForItem(product);
    var taxable = round2(cost * qty);
    var lineTax = round2(taxable * rate);
    var lineTotal = round2(taxable + lineTax);
    taxableTotal = round2(taxableTotal + taxable);
    inputTax = round2(inputTax + lineTax);
    total = round2(total + lineTotal);
    stored.push({
      id: product.id,
      sku: product.sku,
      name: product.name,
      hsn: product.hsn,
      qty: qty,
      cost: round2(cost),
      gstPercent: Math.round(rate * 100),
      taxable: taxable,
      inputTax: lineTax,
      lineTotal: lineTotal
    });
  }

  var purchase = {
    id: db.nextPurchaseId++,
    date: dates.today(),
    createdAt: new Date().toISOString(),
    supplier: supplierRow.name,
    supplierId: supplierRow.id,
    supplierGstin: supplierRow.gstin || '',
    note: String(src.note || '').trim().slice(0, 200),
    items: stored,
    taxable: taxableTotal,
    inputTax: inputTax,
    total: total
  };
  db.purchases.unshift(purchase);
  return { ok: true, purchase: purchase };
};
