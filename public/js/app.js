var allProducts = [];
var cartQuantities = {}; // productId -> qty
var activeCategory = 'all';
var customersList = [];
var previewToken = 0;
var pendingCancelId = null;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function get(url, cb) {
  var x = new XMLHttpRequest();
  x.open('GET', url);
  x.onload = function () {
    try {
      var parsed = JSON.parse(x.responseText);
      noteAuth(x.status, parsed);
      cb(parsed, x.status);
    } catch (e) {
      noteAuth(x.status, null);
      cb(null, x.status);
    }
  };
  x.onerror = function () { cb(null, 0); };
  x.send();
}

function noteAuth(status, body) {
  if (status === 401 && window.showLock) window.showLock(body && body.setupRequired);
}

function post(url, data, cb) {
  var x = new XMLHttpRequest();
  x.open('POST', url);
  x.setRequestHeader('Content-Type', 'application/json');
  x.onload = function () {
    var parsed = {};
    try {
      parsed = JSON.parse(x.responseText);
    } catch (e) {
      parsed = { error: x.responseText || 'Request failed' };
    }
    noteAuth(x.status, parsed);
    cb(x.status, parsed);
  };
  x.onerror = function () { cb(0, { error: 'Network error. Check that ShopLedger is running.' }); };
  x.send(JSON.stringify(data));
}

function fmtMoney(n) {
  var val = Number(n || 0);
  return '₹' + val.toFixed(2);
}

function loadDashboardSummary() {
  get('/api/reports/dashboard', function (data) {
    if (!data || !data.summary) return;
    var s = data.summary;

    document.getElementById('kpi-revenue').textContent = fmtMoney(s.grossRevenue);
    document.getElementById('kpi-tax').textContent =
      'Completed ' + fmtMoney(s.completedRevenue) +
      ' · Pending ' + fmtMoney(s.pendingValue) +
      ' · GST ' + fmtMoney(s.totalTaxCollected);

    document.getElementById('kpi-orders').textContent = s.totalOrders + ' Orders';
    document.getElementById('kpi-orders-sub').textContent =
      s.activeOrdersCount + ' active · ' + s.pendingCount + ' pending · ' + s.cancelledCount + ' cancelled';

    document.getElementById('kpi-khata').textContent = fmtMoney(s.totalKhataReceivable);

    var inv = s.inventory || {};
    document.getElementById('kpi-stock').textContent = (inv.totalSkus || 0) + ' SKUs';
    document.getElementById('kpi-stock-sub').textContent =
      (inv.outOfStockCount || 0) + ' out of stock · ' + (inv.lowStockCount || 0) + ' low stock';

    document.getElementById('badge-orders').textContent = s.totalOrders;

    var alertBtn = document.getElementById('recon-alert-btn');
    var alertText = document.getElementById('recon-alert-text');
    var badgeAudit = document.getElementById('badge-audit');

    if (s.reconciliationMismatchCount > 0) {
      alertBtn.className = 'alert-chip';
      alertText.textContent = s.reconciliationMismatchCount + ' Invoice GST Mismatches (Δ ' + fmtMoney(s.reconciliationTotalDelta) + ')';
      badgeAudit.className = 'tab-badge warn';
      badgeAudit.textContent = s.reconciliationMismatchCount;
    } else {
      alertBtn.className = 'alert-chip ok';
      alertText.textContent = 'Invoices & Ledger Balanced';
      badgeAudit.className = 'tab-badge ok';
      badgeAudit.textContent = 'OK';
    }
  });
}

function renderCatalogTable() {
  var search = (document.getElementById('pos-search').value || '').toLowerCase().trim();
  var html = '';

  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    if (activeCategory !== 'all' && p.category !== activeCategory) continue;
    if (search) {
      var match = p.name.toLowerCase().indexOf(search) !== -1 ||
        p.sku.toLowerCase().indexOf(search) !== -1 ||
        String(p.hsn).indexOf(search) !== -1 ||
        String(p.barcode || '').toLowerCase().indexOf(search) !== -1;
      if (!match) continue;
    }

    var sellable = p.sellable != null ? p.sellable : p.stock;
    var reorder = p.reorderLevel || 10;
    var stockBadge = '';
    if (sellable <= 0) {
      stockBadge = '<span class="stock-pill out">Out of Stock (0)</span>';
    } else if (sellable <= reorder) {
      stockBadge = '<span class="stock-pill low">' + sellable + ' left · reorder ' + reorder + '</span>';
    } else {
      stockBadge = '<span class="stock-pill in">' + sellable + ' Available</span>';
    }

    var reservedNote = p.reserved ? '<div class="prod-cat">Physical: ' + esc(p.stock) + ' · Reserved: ' + esc(p.reserved) + '</div>' : '';
    var curQty = cartQuantities[p.id] || 0;

    html += '<tr>' +
      '<td><div><span class="sku-code">' + esc(p.sku) + '</span><span class="prod-name">' + esc(p.name) + '</span></div>' +
      '<div class="prod-cat">' + esc(p.category) + ' · per ' + esc(p.unit || 'unit') + '</div></td>' +
      '<td><span class="hsn-badge">HSN ' + esc(p.hsn) + '</span><span class="gst-badge">' + esc(p.gstPercent) + '% GST</span></td>' +
      '<td class="r"><strong>' + fmtMoney(p.price) + '</strong></td>' +
      '<td class="r">' + stockBadge + reservedNote + '</td>' +
      '<td class="c">' +
      '<div class="qty-stepper">' +
      '<button type="button" class="qty-btn" onclick="stepQty(' + p.id + ', -1)">-</button>' +
      '<input type="number" min="0" value="' + curQty + '" id="qty-' + p.id + '" onchange="onQtyInput(' + p.id + ', this.value)">' +
      '<button type="button" class="qty-btn" onclick="stepQty(' + p.id + ', 1)">+</button>' +
      '</div>' +
      '</td>' +
      '</tr>';
  }

  if (!html) {
    html = '<tr><td colspan="5" class="c" style="padding:24px;color:#64748b">No products match the current filter.</td></tr>';
  }

  document.querySelector('#products tbody').innerHTML = html;
}

window.stepQty = function (productId, delta) {
  var current = parseInt(cartQuantities[productId] || 0, 10);
  var next = Math.max(0, current + delta);
  cartQuantities[productId] = next;
  var input = document.getElementById('qty-' + productId);
  if (input) input.value = next;
  updateCartPreview();
};

window.onQtyInput = function (productId, rawVal) {
  var val = parseInt(rawVal, 10);
  if (isNaN(val) || val < 0) val = 0;
  cartQuantities[productId] = val;
  updateCartPreview();
};

function getSelectedCartItems() {
  var items = [];
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var q = parseInt(cartQuantities[p.id] || 0, 10);
    if (q > 0) {
      items.push({
        id: p.id,
        name: p.name,
        price: p.price,
        qty: q
      });
    }
  }
  return items;
}

function updateCartPreview() {
  var items = getSelectedCartItems();
  var countEl = document.getElementById('cart-count');
  var listEl = document.getElementById('cart-items-list');
  var feedbackEl = document.getElementById('coupon-feedback');
  var couponCode = document.getElementById('coupon').value;

  var totalUnits = 0;
  for (var i = 0; i < items.length; i++) {
    totalUnits += items[i].qty;
  }
  countEl.textContent = items.length + ' SKUs, ' + totalUnits + ' units';

  if (!items.length) {
    listEl.className = 'cart-items-empty';
    listEl.innerHTML = 'No items selected yet. Adjust quantities in the catalog table.';
    document.getElementById('preview-subtotal').textContent = '₹0.00';
    document.getElementById('preview-discount').textContent = '-₹0.00';
    document.getElementById('preview-tax').textContent = '₹0.00';
    document.getElementById('preview-total').textContent = '₹0.00';
    feedbackEl.textContent = '';
    return;
  }

  var miniHtml = '';
  for (var j = 0; j < items.length; j++) {
    var it = items[j];
    miniHtml += '<div class="cart-mini-item">' +
      '<span>' + esc(it.name) + ' &times; ' + esc(it.qty) + '</span>' +
      '<strong>' + fmtMoney(it.price * it.qty) + '</strong>' +
      '</div>';
  }
  listEl.className = '';
  listEl.innerHTML = miniHtml;

  var token = ++previewToken;
  post('/api/pricing/preview', { items: items, coupon: couponCode }, function (status, res) {
    if (token !== previewToken) return;
    if (!res || !res.totals) return;
    var t = res.totals;
    document.getElementById('preview-subtotal').textContent = fmtMoney(t.subtotal);
    document.getElementById('preview-discount').textContent = '-' + fmtMoney(t.discount);
    document.getElementById('preview-tax').textContent = fmtMoney(t.tax);
    document.getElementById('preview-total').textContent = fmtMoney(t.total);

    if (couponCode && res.couponStatus) {
      if (res.couponStatus.valid) {
        feedbackEl.className = 'field-hint ok';
        feedbackEl.textContent = 'Promo applied: saved ' + fmtMoney(t.discount);
      } else {
        feedbackEl.className = 'field-hint err';
        feedbackEl.textContent = res.couponStatus.error;
      }
    } else {
      feedbackEl.textContent = '';
    }
  });
}

function renderCategoryPills() {
  var bar = document.getElementById('pos-categories');
  var seen = {};
  var cats = [];
  for (var i = 0; i < allProducts.length; i++) {
    var cat = allProducts[i].category || 'General';
    if (!seen[cat]) {
      seen[cat] = true;
      cats.push(cat);
    }
  }
  if (activeCategory !== 'all' && !seen[activeCategory]) activeCategory = 'all';

  var html = '<button type="button" class="cat-pill' + (activeCategory === 'all' ? ' active' : '') + '" data-cat="all">All Items</button>';
  for (var j = 0; j < cats.length; j++) {
    html += '<button type="button" class="cat-pill' + (activeCategory === cats[j] ? ' active' : '') + '" data-cat="' + esc(cats[j]) + '">' + esc(cats[j]) + '</button>';
  }
  bar.innerHTML = html;
  var buttons = bar.querySelectorAll('.cat-pill');
  for (var k = 0; k < buttons.length; k++) {
    buttons[k].onclick = function () {
      activeCategory = this.getAttribute('data-cat');
      renderCategoryPills();
      renderCatalogTable();
    };
  }
}

function fillStockSelect() {
  var sel = document.getElementById('stock-product');
  if (!sel) return;
  var current = sel.value;
  var html = '';
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    html += '<option value="' + esc(p.id) + '">' + esc(p.sku) + ' — ' + esc(p.name) + '</option>';
  }
  sel.innerHTML = html;
  if (current) sel.value = current;
}

function loadProducts() {
  get('/api/products', function (data) {
    if (!data) return;
    allProducts = data;
    renderCategoryPills();
    renderCatalogTable();
    renderInventoryAuditTable();
    fillStockSelect();
  });
}

function loadCustomersDropdown() {
  get('/api/customers', function (data) {
    if (!data || !data.customers) return;
    customersList = data.customers;

    var posSelect = document.getElementById('customer-select');
    var settleSelect = document.getElementById('settle-customer');

    var posOpts = '<option value="">-- Walk-in / Custom Name --</option>';
    var settleOpts = '';

    for (var i = 0; i < customersList.length; i++) {
      var c = customersList[i];
      posOpts += '<option value="' + esc(c.id) + '">' + esc(c.name) + ' (' + esc(c.type) + ' · Due: ' + fmtMoney(c.balance) + ')</option>';
      settleOpts += '<option value="' + esc(c.id) + '">' + esc(c.name) + ' (Due: ' + fmtMoney(c.balance) + ')</option>';
    }

    var keepPos = posSelect.value;
    var keepSettle = settleSelect.value;
    posSelect.innerHTML = posOpts;
    settleSelect.innerHTML = settleOpts;
    if (keepPos) posSelect.value = keepPos;
    if (keepSettle) settleSelect.value = keepSettle;
    updateCreditHint();

    renderKhataTable(data.customers, data.settlements || []);
  });
}

function loadOrders() {
  var search = document.getElementById('orders-search').value || '';
  var status = document.getElementById('orders-status').value || 'all';
  var from = document.getElementById('orders-from').value || '';
  var to = document.getElementById('orders-to').value || '';

  var qs = '?status=' + encodeURIComponent(status) +
    '&search=' + encodeURIComponent(search) +
    '&from=' + encodeURIComponent(from) +
    '&to=' + encodeURIComponent(to);

  get('/api/orders' + qs, function (data) {
    if (!data) return;
    var html = '';
    for (var i = 0; i < data.length; i++) {
      var o = data[i];
      var itemSummary = (o.items || []).map(function (it) {
        return it.name + ' (' + it.qty + ')';
      }).join(', ');

      var st = o.status || 'completed';
      var cancelBtn = (st !== 'cancelled' && st !== 'returned')
        ? (st === 'pending' ? ' <button type="button" class="btn btn-ghost btn-sm" onclick="startEdit(' + o.id + ')">Edit</button>' : '') +
          ' <button type="button" class="btn btn-ghost btn-sm" onclick="startReturn(' + o.id + ')">Return</button>' +
          ' <button type="button" class="btn btn-danger-outline" onclick="cancelOrder(' + o.id + ')">Cancel</button>'
        : '';

      html += '<tr>' +
        '<td><strong>#' + esc(o.id) + '</strong></td>' +
        '<td>' + esc(o.date) + '</td>' +
        '<td><strong>' + esc(o.customer || 'Walk-in') + '</strong></td>' +
        '<td style="max-width:260px;font-size:12px;color:#475569">' + esc(itemSummary) + '</td>' +
        '<td><span class="sku-code">' + esc((o.paymentMode || 'cash').toUpperCase()) + '</span></td>' +
        '<td>' + (o.coupon ? '<span class="gst-badge">' + esc(o.coupon) + '</span>' : '<span style="color:#94a3b8">-</span>') + '</td>' +
        '<td class="r">' + fmtMoney(o.subtotal) + '</td>' +
        '<td class="r" style="color:#15803d">' + (o.discount ? '-' + fmtMoney(o.discount) : '₹0.00') + '</td>' +
        '<td class="r">' + fmtMoney(o.tax) + '</td>' +
        '<td class="r"><strong>' + fmtMoney(o.total) + '</strong></td>' +
        '<td><span class="status-pill ' + esc(st) + '">' + esc(st) + '</span></td>' +
        '<td class="r" style="white-space:nowrap">' +
        '<a class="btn-link" href="/orders/' + encodeURIComponent(o.id) + '/invoice" target="_blank">Invoice &nearr;</a>' +
        cancelBtn +
        '</td>' +
        '</tr>';
    }

    if (!html) {
      html = '<tr><td colspan="12" class="c" style="padding:24px;color:#64748b">No orders match the selected criteria.</td></tr>';
    }

    document.querySelector('#orders tbody').innerHTML = html;
    if (window.loadPrintQueue) window.loadPrintQueue();
  });
}

window.cancelOrder = function (orderId) {
  var dlg = document.getElementById('cancel-dialog');
  pendingCancelId = orderId;
  document.getElementById('cancel-dialog-text').textContent =
    'Order #' + orderId + ' will be reversed. Sold units go back on the shelf, and a khata debit is removed from the customer account.';
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else confirmCancel(orderId);
};

function confirmCancel(orderId) {
  var msgEl = document.getElementById('orders-action-msg');
  post('/api/orders/' + orderId + '/cancel', { reason: 'Cancelled from Order Register' }, function (status, res) {
    if (status === 200) {
      msgEl.className = 'ok';
      msgEl.textContent = 'Order #' + orderId + ' is cancelled. Stock is back on the shelf and any khata debit was reversed.';
      loadOrders();
      loadProducts();
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      msgEl.className = 'err';
      msgEl.textContent = (res && res.error) ? res.error : 'Failed to cancel order';
    }
  });
};

function renderKhataTable(customers, settlements) {
  var html = '';
  for (var i = 0; i < customers.length; i++) {
    var c = customers[i];
    var balColor = c.balance > 0 ? '#b91c1c' : '#15803d';
    html += '<tr>' +
      '<td><strong>' + esc(c.name) + '</strong><div class="prod-cat">' + esc(c.phone) + '</div></td>' +
      '<td><span class="sku-code">' + esc(c.type) + '</span>' +
      (c.gstin ? '<div class="prod-cat">' + esc(c.gstin) + '</div>' : '') + '</td>' +
      '<td class="r">' + fmtMoney(c.creditLimit) + '</td>' +
      '<td class="r">' + fmtMoney(c.openingBalance) + '</td>' +
      '<td class="r">' + fmtMoney(c.totalBilled) + '</td>' +
      '<td class="r">' + fmtMoney(c.totalSettled) + '</td>' +
      '<td class="r"><strong style="color:' + balColor + '">' + fmtMoney(c.balance) + '</strong></td>' +
      '<td class="r"><button type="button" class="btn btn-ghost btn-sm" onclick="prefillSettlement(' + c.id + ')">Settle</button></td>' +
      '</tr>';
  }
  document.querySelector('#customers-table tbody').innerHTML = html;

  var feedHtml = '';
  for (var j = 0; j < settlements.length; j++) {
    var s = settlements[j];
    feedHtml += '<div class="settlement-card">' +
      '<div class="settlement-card-top"><span>' + esc(s.customerName) + '</span><span style="color:#15803d">+' + fmtMoney(s.amount) + '</span></div>' +
      '<div class="settlement-card-sub">' + esc(s.date) + ' · ' + esc(String(s.mode).toUpperCase()) + ' · ' + esc(s.note || '') + '</div>' +
      '</div>';
  }
  document.getElementById('settlements-list').innerHTML = feedHtml || '<div class="prod-cat">No settlements logged yet.</div>';
}

window.prefillSettlement = function (customerId) {
  document.getElementById('settle-customer').value = String(customerId);
  document.getElementById('settle-amount').focus();
};

function renderInventoryAuditTable() {
  var html = '';
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var sellable = p.sellable != null ? p.sellable : p.stock;
    var reorder = p.reorderLevel || 10;
    var health = '<span class="stock-pill in">Healthy</span>';
    if (sellable === 0) {
      health = '<span class="stock-pill out">Depleted</span>';
    } else if (sellable <= reorder) {
      health = '<span class="stock-pill low">Below reorder (' + esc(reorder) + ')</span>';
    }

    html += '<tr>' +
      '<td><span class="sku-code">' + esc(p.sku) + '</span></td>' +
      '<td><strong>' + esc(p.name) + '</strong></td>' +
      '<td>' + esc(p.category) + '</td>' +
      '<td><span class="hsn-badge">' + esc(p.hsn) + '</span></td>' +
      '<td class="r">' + p.gstPercent + '%</td>' +
      '<td class="r">' + fmtMoney(p.price) + '</td>' +
      '<td class="r">' + p.stock + '</td>' +
      '<td class="r">' + (p.reserved || 0) + '</td>' +
      '<td class="r"><strong>' + sellable + '</strong></td>' +
      '<td>' + health + '</td>' +
      '<td><a class="btn-link" href="/api/products/' + encodeURIComponent(p.id) + '/labels" target="_blank">Labels</a></td>' +
      '</tr>';
  }
  document.querySelector('#inventory-audit-table tbody').innerHTML = html;
}

function loadGstReconciliation() {
  get('/api/reports/gst-reconciliation', function (data) {
    if (!data || !data.rows) return;
    var pill = document.getElementById('recon-summary-pill');
    if (data.mismatchCount > 0) {
      pill.className = 'status-pill cancelled';
      pill.textContent = data.mismatchCount + ' of ' + data.totalChecked + ' Orders Mismatched (Δ ' + fmtMoney(data.totalDelta) + ')';
    } else {
      pill.className = 'status-pill completed';
      pill.textContent = 'All ' + data.totalChecked + ' Active Invoices Balanced';
    }

    var html = '';
    for (var i = 0; i < data.rows.length; i++) {
      var r = data.rows[i];
      var badge = r.matched
        ? '<span class="status-pill completed">Matched</span>'
        : '<span class="status-pill cancelled">Mismatch</span>';

      var deltaStr = (r.delta > 0 ? '+' : '') + fmtMoney(r.delta);
      var deltaStyle = r.matched ? 'color:#15803d' : 'color:#b91c1c;font-weight:700';

      html += '<tr>' +
        '<td><a class="btn-link" href="/orders/' + r.orderId + '/invoice" target="_blank">#' + r.orderId + ' &nearr;</a></td>' +
        '<td>' + esc(r.date) + '</td>' +
        '<td>' + esc(r.customer) + '</td>' +
        '<td>' + (r.coupon ? '<span class="gst-badge">' + esc(r.coupon) + '</span>' : '-') + '</td>' +
        '<td class="r">' + fmtMoney(r.ledgerSubtotal) + '</td>' +
        '<td class="r">-' + fmtMoney(r.ledgerDiscount) + '</td>' +
        '<td class="r">' + fmtMoney(r.ledgerTax) + '</td>' +
        '<td class="r"><strong>' + fmtMoney(r.ledgerTotal) + '</strong></td>' +
        '<td class="r">-' + fmtMoney(r.invoiceDiscount) + '</td>' +
        '<td class="r">' + fmtMoney(r.invoiceTax) + '</td>' +
        '<td class="r"><strong>' + fmtMoney(r.invoiceTotal) + '</strong></td>' +
        '<td class="r" style="' + deltaStyle + '">' + deltaStr + '</td>' +
        '<td>' + badge + '</td>' +
        '</tr>';
    }
    document.querySelector('#recon-table tbody').innerHTML = html;
  });
  get('/api/reports/gst-summary', function (summary) {
    var el = document.getElementById('gst-summary');
    if (!el || !summary) return;
    el.textContent = 'Output GST ' + fmtMoney(summary.outputTax) + ' on taxable ' + fmtMoney(summary.outputTaxable) +
      ' · purchase input credit ' + fmtMoney(summary.inputTax) + ' · net payable ' + fmtMoney(summary.netPayable);
  });
}

function updateCreditHint() {
  var el = document.getElementById('credit-hint');
  var id = document.getElementById('customer-select').value;
  var mode = document.getElementById('payment-mode').value;
  if (!id || mode !== 'khata') {
    el.textContent = mode === 'khata' ? 'Choose a khata account before billing to credit.' : '';
    return;
  }
  var found = null;
  for (var i = 0; i < customersList.length; i++) {
    if (String(customersList[i].id) === String(id)) found = customersList[i];
  }
  if (!found) {
    el.textContent = '';
    return;
  }
  var room = Number(found.creditLimit || 0) - Number(found.balance || 0);
  el.className = room <= 0 ? 'field-hint err' : 'field-hint';
  el.textContent = 'Due ' + fmtMoney(found.balance) + ' · credit left ' + fmtMoney(room) + ' of ' + fmtMoney(found.creditLimit);
}

function showTab(which) {
  var tabs = ['new', 'orders', 'khata', 'audit', 'purchases', 'shop'];
  if (tabs.indexOf(which) === -1) which = 'new';
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    document.getElementById('view-' + t).style.display = (t === which) ? '' : 'none';
    document.getElementById('tab-' + t).className = (t === which) ? 'tab-link active' : 'tab-link';
  }
  if (location.hash !== '#' + which) history.replaceState(null, '', '#' + which);
  if (which === 'orders') loadOrders();
  if (which === 'khata') loadCustomersDropdown();
  if (which === 'audit') {
    loadGstReconciliation();
    renderInventoryAuditTable();
  }
  if (which === 'purchases' && window.loadPurchases) window.loadPurchases();
  if (which === 'shop' && window.loadShop) window.loadShop();
}

// Event bindings
document.getElementById('tab-new').onclick = function () { showTab('new'); return false; };
document.getElementById('tab-orders').onclick = function () { showTab('orders'); return false; };
document.getElementById('tab-khata').onclick = function () { showTab('khata'); return false; };
document.getElementById('tab-audit').onclick = function () { showTab('audit'); return false; };
document.getElementById('tab-purchases').onclick = function () { showTab('purchases'); return false; };
document.getElementById('tab-shop').onclick = function () { showTab('shop'); return false; };
document.getElementById('recon-alert-btn').onclick = function () { showTab('audit'); };

document.getElementById('pos-search').oninput = function () {
  renderCatalogTable();
};

document.getElementById('barcode-entry').onkeydown = function (ev) {
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  var code = this.value.trim().toLowerCase();
  this.value = '';
  if (!code) return;
  for (var i = 0; i < allProducts.length; i++) {
    if (String(allProducts[i].barcode || '').toLowerCase() === code) {
      window.stepQty(allProducts[i].id, 1);
      return;
    }
  }
};

var promoChips = document.querySelectorAll('#promo-chips .promo-chip');
for (var pIdx = 0; pIdx < promoChips.length; pIdx++) {
  promoChips[pIdx].onclick = function () {
    document.getElementById('coupon').value = this.getAttribute('data-code');
    updateCartPreview();
  };
}

document.getElementById('coupon').oninput = function () {
  updateCartPreview();
};

document.getElementById('customer-select').onchange = function () {
  var val = this.value;
  var walkinGroup = document.getElementById('walkin-name-group');
  walkinGroup.style.display = val ? 'none' : '';
  updateCreditHint();
};

document.getElementById('payment-mode').onchange = function () {
  updateCreditHint();
};

document.getElementById('clear-cart').onclick = function () {
  cartQuantities = {};
  document.getElementById('coupon').value = '';
  document.getElementById('customer').value = '';
  document.getElementById('customer-select').value = '';
  document.getElementById('walkin-name-group').style.display = '';
  document.getElementById('msg').className = '';
  document.getElementById('msg').textContent = '';
  updateCreditHint();
  renderCatalogTable();
  updateCartPreview();
};

document.getElementById('place').onclick = function () {
  var items = getSelectedCartItems();
  var msg = document.getElementById('msg');
  var btn = document.getElementById('place');
  if (!items.length) {
    msg.className = 'err';
    msg.textContent = 'Pick at least one item from the catalog';
    return;
  }

  var selectedCustId = document.getElementById('customer-select').value;
  var payload = {
    items: items,
    customerId: selectedCustId ? Number(selectedCustId) : null,
    customer: document.getElementById('customer').value,
    paymentMode: document.getElementById('payment-mode').value,
    status: document.getElementById('order-status').value,
    coupon: document.getElementById('coupon').value
  };

  btn.disabled = true;
  post('/api/orders', payload, function (status, res) {
    btn.disabled = false;
    if (status === 201) {
      cartQuantities = {};
      msg.className = 'ok';
      msg.textContent = '';
      msg.appendChild(document.createTextNode('Order #' + res.id + ' placed. Ledger total ' + fmtMoney(res.total) + '. '));
      var link = document.createElement('a');
      link.href = '/orders/' + encodeURIComponent(res.id) + '/invoice';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Open GST invoice';
      msg.appendChild(link);
      loadProducts();
      updateCartPreview();
      loadDashboardSummary();
      loadCustomersDropdown();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) ? res.error : 'Order failed';
    }
  });
};

document.getElementById('btn-filter-orders').onclick = function () {
  loadOrders();
};

document.getElementById('btn-reset-orders').onclick = function () {
  document.getElementById('orders-search').value = '';
  document.getElementById('orders-status').value = 'all';
  document.getElementById('orders-from').value = '';
  document.getElementById('orders-to').value = '';
  loadOrders();
};

document.getElementById('settle-form').onsubmit = function (ev) {
  ev.preventDefault();
  var custId = document.getElementById('settle-customer').value;
  var amount = document.getElementById('settle-amount').value;
  var mode = document.getElementById('settle-mode').value;
  var note = document.getElementById('settle-note').value;
  var khataMsg = document.getElementById('khata-msg');
  var btn = document.getElementById('btn-record-settlement');
  btn.disabled = true;

  post('/api/customers/' + encodeURIComponent(custId) + '/settle', {
    amount: Number(amount),
    mode: mode,
    note: note
  }, function (status, res) {
    btn.disabled = false;
    if (status === 201) {
      khataMsg.className = 'ok';
      khataMsg.textContent = 'Recorded settlement for ' + res.customer.name + '. Updated balance: ' + fmtMoney(res.customer.balance);
      document.getElementById('settle-amount').value = '';
      document.getElementById('settle-note').value = '';
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      khataMsg.className = 'err';
      khataMsg.textContent = (res && res.error) ? res.error : 'Failed to record settlement';
    }
  });
};

document.getElementById('customer-form').onsubmit = function (ev) {
  ev.preventDefault();
  var khataMsg = document.getElementById('khata-msg');
  post('/api/customers', {
    name: document.getElementById('new-customer-name').value,
    phone: document.getElementById('new-customer-phone').value,
    type: document.getElementById('new-customer-type').value,
    gstin: document.getElementById('new-customer-gstin').value,
    creditLimit: document.getElementById('new-customer-limit').value,
    openingBalance: document.getElementById('new-customer-opening').value
  }, function (status, res) {
    if (status === 201) {
      khataMsg.className = 'ok';
      khataMsg.textContent = res.name + ' is on the khata. Opening due ' + fmtMoney(res.balance) + '.';
      document.getElementById('customer-form').reset();
      loadCustomersDropdown();
    } else {
      khataMsg.className = 'err';
      khataMsg.textContent = (res && res.error) ? res.error : 'Could not save the customer';
    }
  });
};

document.getElementById('stock-form').onsubmit = function (ev) {
  ev.preventDefault();
  var msgEl = document.getElementById('stock-msg');
  var id = document.getElementById('stock-product').value;
  var delta = document.getElementById('stock-delta').value;
  var reserved = document.getElementById('stock-reserved').value;
  var body = {};
  if (delta !== '') body.stockDelta = Number(delta);
  if (reserved !== '') body.reserved = Number(reserved);
  post('/api/products/' + encodeURIComponent(id) + '/adjust', body, function (status, res) {
    if (status === 200) {
      msgEl.className = 'ok';
      msgEl.textContent = res.sku + ' now has ' + res.stock + ' on the shelf, ' + res.sellable + ' sellable.';
      document.getElementById('stock-delta').value = '';
      document.getElementById('stock-reserved').value = '';
      loadProducts();
      loadDashboardSummary();
    } else {
      msgEl.className = 'err';
      msgEl.textContent = (res && res.error) ? res.error : 'Stock update failed';
    }
  });
};

document.getElementById('product-form').onsubmit = function (ev) {
  ev.preventDefault();
  var msgEl = document.getElementById('stock-msg');
  post('/api/products', {
    sku: document.getElementById('new-sku').value,
    name: document.getElementById('new-name').value,
    category: document.getElementById('new-category').value,
    unit: document.getElementById('new-unit').value,
    hsn: document.getElementById('new-hsn').value,
    barcode: document.getElementById('new-barcode').value,
    price: Number(document.getElementById('new-price').value),
    stock: document.getElementById('new-stock').value === '' ? 0 : Number(document.getElementById('new-stock').value),
    reorderLevel: document.getElementById('new-reorder').value === '' ? 10 : Number(document.getElementById('new-reorder').value)
  }, function (status, res) {
    if (status === 201) {
      msgEl.className = 'ok';
      msgEl.textContent = res.sku + ' added at ' + fmtMoney(res.price) + ' (' + res.gstPercent + '% GST).';
      document.getElementById('product-form').reset();
      document.getElementById('new-stock').value = '0';
      document.getElementById('new-reorder').value = '10';
      loadProducts();
      loadDashboardSummary();
    } else {
      msgEl.className = 'err';
      msgEl.textContent = (res && res.error) ? res.error : 'Could not add the product';
    }
  });
};

document.getElementById('cancel-dialog').addEventListener('close', function () {
  var dlg = document.getElementById('cancel-dialog');
  if (dlg.returnValue === 'confirm' && pendingCancelId != null) confirmCancel(pendingCancelId);
  pendingCancelId = null;
});

window.apiGet = get;
window.apiPost = post;
window.reloadCatalog = loadProducts;
window.showDeskTab = showTab;

function bootDesk() {
  var bootTab = (location.hash || '#new').replace('#', '');
  showTab(bootTab);
  loadProducts();
  loadCustomersDropdown();
  loadDashboardSummary();
  loadGstReconciliation();
}

window.bootDesk = bootDesk;

get('/api/auth/status', function (data, status) {
  if (!data || status === 0) return;
  if (data.setupRequired || !data.authenticated) {
    if (window.showLock) window.showLock(!!data.setupRequired);
    return;
  }
  bootDesk();
});
