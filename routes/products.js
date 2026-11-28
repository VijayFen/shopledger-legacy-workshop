var express = require('express');
var store = require('../lib/store');
var inventory = require('../lib/inventory');
var tax = require('../lib/tax');
var coupons = require('../lib/coupons');

function expose(status, message) {
  var err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

var router = express.Router();

router.get('/products', function (req, res) {
  var db = store.read();
  var category = req.query.category;
  var search = (req.query.search || '').toLowerCase().trim();

  var list = (db.products || []).map(function (p) {
    return {
      id: p.id,
      sku: p.sku || ('SKU-' + p.id),
      name: p.name,
      category: p.category || 'General',
      unit: p.unit || 'unit',
      hsn: p.hsn || '',
      barcode: p.barcode || '',
      gstPercent: tax.getSlabPercent(p),
      price: p.price,
      stock: p.stock,
      reserved: p.reserved || 0,
      sellable: inventory.getSellableStock(p),
      reorderLevel: p.reorderLevel || 10
    };
  });

  if (category && category !== 'all') {
    list = list.filter(function (p) {
      return p.category.toLowerCase() === category.toLowerCase();
    });
  }

  if (search) {
    list = list.filter(function (p) {
      return p.name.toLowerCase().indexOf(search) !== -1 ||
        p.sku.toLowerCase().indexOf(search) !== -1 ||
        p.hsn.indexOf(search) !== -1 ||
        String(p.barcode || '').toLowerCase().indexOf(search) !== -1;
    });
  }

  res.json(list);
});

function publicProduct(p) {
  return {
    id: p.id,
    sku: p.sku || ('SKU-' + p.id),
    name: p.name,
    category: p.category || 'General',
    unit: p.unit || 'unit',
    hsn: p.hsn || '',
    gstPercent: tax.getSlabPercent(p),
    price: p.price,
    stock: p.stock,
    reserved: p.reserved || 0,
    sellable: inventory.getSellableStock(p),
    reorderLevel: p.reorderLevel || 10
  };
}

function nextProductId(products) {
  var max = 0;
  for (var i = 0; i < products.length; i++) {
    if (Number(products[i].id) > max) max = Number(products[i].id);
  }
  return max + 1;
}

router.post('/products', function (req, res, next) {
  try {
  var created = store.commit(function (db) {
  var body = req.body || {};
  var name = String(body.name || '').trim();
  var sku = String(body.sku || '').trim().toUpperCase();
  var category = String(body.category || 'General').trim();
  var unit = String(body.unit || 'unit').trim();
  var hsn = String(body.hsn || '').trim();
  var price = Number(body.price);
  var stock = body.stock === '' || body.stock == null ? 0 : Number(body.stock);
  var reorder = body.reorderLevel === '' || body.reorderLevel == null ? 10 : Number(body.reorderLevel);

  if (!name || name.length > 80) throw expose(400, 'Product name is required');
  if (!sku || sku.length > 24 || !/^[A-Z0-9-]+$/.test(sku)) {
    throw expose(400, 'SKU must use letters, numbers, and dashes');
  }
  if (!/^\d{4,8}$/.test(hsn)) throw expose(400, 'HSN must be 4 to 8 digits');
  if (!isFinite(price) || price <= 0 || price > 10000000) {
    throw expose(400, 'Price must be greater than zero');
  }
  if (!isFinite(stock) || stock < 0 || Math.round(stock) !== stock) {
    throw expose(400, 'Opening stock must be a whole number');
  }
  if (!isFinite(reorder) || reorder < 0 || Math.round(reorder) !== reorder) {
    throw expose(400, 'Reorder level must be a whole number');
  }
  for (var i = 0; i < db.products.length; i++) {
    if (String(db.products[i].sku).toUpperCase() === sku) {
      throw expose(409, 'SKU ' + sku + ' already exists');
    }
  }

  var product = {
    id: nextProductId(db.products),
    sku: sku,
    name: name,
    category: category.slice(0, 40) || 'General',
    unit: unit.slice(0, 12) || 'unit',
    hsn: hsn,
    barcode: String(body.barcode || '').trim().slice(0, 32),
    price: Math.round(price * 100) / 100,
    stock: stock,
    reserved: 0,
    reorderLevel: reorder
  };
  db.products.push(product);
  store.appendAudit(db, 'PRODUCT_CREATED', sku + ' ' + name);
  return publicProduct(product);
  });
  res.status(201).json(created);
  } catch (err) { next(err); }
});

router.post('/products/:id/adjust', function (req, res, next) {
  try {
  var updated = store.commit(function (db) {
  var body = req.body || {};
  var product = inventory.find(db.products, req.params.id);
  if (!product) throw expose(404, 'Product not found');

  var touched = false;
  if (body.stockDelta !== '' && body.stockDelta != null) {
    var received = inventory.receive(db.products, product.id, body.stockDelta);
    if (!received.ok) throw expose(400, received.msg);
    touched = true;
  }
  if (body.reserved !== '' && body.reserved != null) {
    var held = inventory.setReserved(db.products, product.id, body.reserved);
    if (!held.ok) throw expose(400, held.msg);
    touched = true;
  }
  if (!touched) throw expose(400, 'Provide a stock change or a reserved hold');

  store.appendAudit(db, 'STOCK_ADJUSTED', product.sku + ' stock ' + product.stock + ', reserved ' + (product.reserved || 0));
  return publicProduct(product);
  });
  res.json(updated);
  } catch (err) { next(err); }
});

router.get('/products/:id/labels', function (req, res) {
  var barcode = require('../lib/barcode');
  var shop = require('../lib/shop');
  var db = store.read();
  var product = inventory.find(db.products, req.params.id);
  if (!product) return res.status(404).send('Product not found');
  var copies = Math.max(1, Math.min(40, Number(req.query.copies) || 1));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(barcode.labelsHtml(product, copies, shop.view(db).name));
});

router.get('/coupons', function (req, res) {
  res.json(coupons.listActive(store.read().coupons));
});

module.exports = router;
