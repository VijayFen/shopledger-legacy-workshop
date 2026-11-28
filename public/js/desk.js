var pendingReturnId = null;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(n) {
  return '₹' + Number(n || 0).toFixed(2);
}

window.showLock = function (setupRequired) {
  var screen = document.getElementById('lock-screen');
  screen.hidden = false;
  document.getElementById('setup-form').hidden = !setupRequired;
  document.getElementById('login-form').hidden = !!setupRequired;
  document.getElementById('recover-form').hidden = true;
};

function hideLock() {
  document.getElementById('lock-screen').hidden = true;
}

document.getElementById('setup-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/auth/setup', {
    name: document.getElementById('setup-name').value,
    pin: document.getElementById('setup-pin').value
  }, function (status, res) {
    var msg = document.getElementById('setup-msg');
    if (status === 201) {
      msg.className = 'ok';
      msg.textContent = 'PIN saved.';
      var loginMsg = document.getElementById('login-msg');
      loginMsg.className = 'ok';
      loginMsg.textContent = 'Write this recovery code down. It is shown once: ' + (res.recoveryCode || '');
      window.showLock(false);
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not save the PIN';
    }
  });
};

document.getElementById('login-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/auth/login', {
    name: document.getElementById('login-name').value,
    pin: document.getElementById('login-pin').value
  }, function (status, res) {
    var msg = document.getElementById('login-msg');
    if (status === 200) {
      hideLock();
      document.getElementById('login-pin').value = '';
      msg.textContent = '';
      window.bootDesk();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not unlock';
    }
  });
};

document.getElementById('forgot-pin').onclick = function () {
  document.getElementById('login-form').hidden = true;
  document.getElementById('recover-form').hidden = false;
};

document.getElementById('recover-back').onclick = function () {
  document.getElementById('recover-form').hidden = true;
  document.getElementById('login-form').hidden = false;
};

document.getElementById('recover-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/auth/recover', {
    name: document.getElementById('recover-name').value,
    code: document.getElementById('recover-code').value,
    pin: document.getElementById('recover-pin').value
  }, function (status, res) {
    var msg = document.getElementById('recover-msg');
    if (status === 200) {
      msg.className = 'ok';
      msg.textContent = 'PIN reset for ' + res.name + '. Sign in with the new PIN.';
      document.getElementById('recover-pin').value = '';
      document.getElementById('recover-code').value = '';
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not reset the PIN';
    }
  });
};

document.getElementById('logout-btn').onclick = function () {
  window.apiPost('/api/auth/logout', {}, function () {
    window.showLock(false);
  });
};

var purchaseDraft = [];

function renderPurchaseDraft() {
  var html = '';
  purchaseDraft.forEach(function (line, idx) {
    html += '<li>' + esc(line.label) + ' × ' + esc(line.qty) + ' @ ' + money(line.cost) +
      ' <button type="button" class="btn btn-ghost btn-sm" data-idx="' + idx + '">Remove</button></li>';
  });
  var list = document.getElementById('purchase-draft');
  list.innerHTML = html || '<li>No extra lines yet. Add one, or receive the line above.</li>';
  var buttons = list.querySelectorAll('button');
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].onclick = function () {
      purchaseDraft.splice(Number(this.getAttribute('data-idx')), 1);
      renderPurchaseDraft();
    };
  }
}

document.getElementById('add-purchase-line').onclick = function () {
  var sel = document.getElementById('purchase-product');
  var label = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : 'Item';
  purchaseDraft.push({
    id: Number(sel.value),
    qty: Number(document.getElementById('purchase-qty').value),
    cost: Number(document.getElementById('purchase-cost').value),
    label: label
  });
  renderPurchaseDraft();
};

window.loadPurchases = function () {
  window.apiGet('/api/products', function (products) {
    var sel = document.getElementById('purchase-product');
    var html = '';
    (products || []).forEach(function (p) {
      html += '<option value="' + esc(p.id) + '">' + esc(p.sku) + ' — ' + esc(p.name) + '</option>';
    });
    sel.innerHTML = html;
  });
  window.apiGet('/api/purchases', function (rows) {
    var html = '';
    (rows || []).forEach(function (p) {
      var lines = (p.items || []).map(function (it) { return it.name + ' x ' + it.qty; }).join(', ');
      html += '<tr><td>#' + esc(p.id) + '</td><td>' + esc(p.date) + '</td><td>' + esc(p.supplier) + '</td><td>' + esc(lines) + '</td><td class="r">' + money(p.total) + '</td></tr>';
    });
    document.querySelector('#purchases-table tbody').innerHTML = html || '<tr><td colspan="5">No purchases yet.</td></tr>';
  });
  window.apiGet('/api/payables', function (data) {
    if (!data) return;
    var list = '';
    var options = '';
    (data.suppliers || []).forEach(function (s) {
      list += '<div class="prod-cat">' + esc(s.name) + ' · purchased ' + money(s.purchased) + ' · paid ' + money(s.paid) + ' · due ' + money(s.balance) + '</div>';
      options += '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>';
    });
    document.getElementById('payable-list').innerHTML = list || '<div class="prod-cat">No suppliers yet.</div>';
    document.getElementById('pay-supplier').innerHTML = options;
    var lines = '';
    (data.bankLines || []).slice(0, 12).forEach(function (line) {
      lines += '<div class="prod-cat">' + esc(line.date) + ' ' + money(line.amount) + ' ' + esc(line.narration) +
        ' · applied ' + money(line.applied) + ' · left ' + money(line.remaining) + '</div>';
    });
    (data.receipts || []).forEach(function (receipt) {
      if (!receipt.remaining && receipt.remaining !== 0) return;
      lines += '<div class="prod-cat">Khata ' + esc(receipt.customerName) + ' ' + money(receipt.amount) +
        ' · banked ' + money(receipt.banked) + ' · left ' + money(receipt.remaining) + '</div>';
    });
    document.getElementById('bank-lines').innerHTML = lines;
  });
};

document.getElementById('purchase-form').onsubmit = function (ev) {
  ev.preventDefault();
  var msg = document.getElementById('purchase-msg');
  var items = purchaseDraft.length ? purchaseDraft.map(function (line) {
    return { id: line.id, qty: line.qty, cost: line.cost };
  }) : [{
    id: Number(document.getElementById('purchase-product').value),
    qty: Number(document.getElementById('purchase-qty').value),
    cost: Number(document.getElementById('purchase-cost').value)
  }];
  window.apiPost('/api/purchases', {
    supplier: document.getElementById('purchase-supplier').value,
    note: document.getElementById('purchase-note').value,
    items: items
  }, function (status, res) {
    if (status === 201) {
      msg.className = 'ok';
      msg.textContent = 'Received #' + res.id + ' from ' + res.supplier + ' for ' + money(res.total) +
        ' including input GST ' + money(res.inputTax) + '.';
      purchaseDraft = [];
      renderPurchaseDraft();
      document.getElementById('purchase-form').reset();
      document.getElementById('purchase-qty').value = '1';
      window.loadPurchases();
      if (window.reloadCatalog) window.reloadCatalog();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Purchase failed';
    }
  });
};

window.loadShop = function () {
  window.apiGet('/api/shop', function (data) {
    if (!data || !data.shop) return;
    document.getElementById('shop-name').value = data.shop.name || '';
    document.getElementById('shop-address').value = data.shop.address || '';
    document.getElementById('shop-phone').value = data.shop.phone || '';
    document.getElementById('shop-state').value = data.shop.stateCode || '';
    document.getElementById('shop-gstin').value = data.shop.gstinIsPlaceholder ? '' : (data.shop.gstin || '');
    var banner = document.getElementById('gstin-banner');
    if (data.shop.gstinIsPlaceholder) {
      banner.style.display = '';
      banner.textContent = 'The GSTIN on invoices is still the sample 27AAAAA0000A1Z5. Enter the shop certificate GSTIN before you issue a real tax invoice.';
    } else {
      banner.style.display = 'none';
    }
    var list = '';
    (data.coupons || []).forEach(function (c) {
      list += '<div class="prod-cat">' + esc(c.code) + ' · ' + (c.type === 'percent' ? esc(c.value) + '%' : '₹' + esc(c.value)) + (c.active ? '' : ' · inactive') + '</div>';
    });
    document.getElementById('coupon-list').innerHTML = list || '<div class="prod-cat">No coupons.</div>';
    var d = data.drawer || {};
    document.getElementById('drawer-summary').textContent =
      'Opening float ' + money(d.openingFloat) + ' · cash sales ' + money(d.cashSales) +
      ' · refunds ' + money(d.cashRefunds) + ' · khata cash ' + money(d.cashReceipts) +
      ' · expected in till ' + money(d.expected) +
      ' · expected UPI ' + money(d.expectedUpi) + ' · expected NEFT ' + money(d.expectedNeft);
  });
  window.apiGet('/api/auth/users', function (users, status) {
    var form = document.getElementById('staff-form');
    if (status !== 200 || !users) {
      form.hidden = true;
      return;
    }
    form.hidden = false;
    var list = '';
    var options = '';
    users.forEach(function (u) {
      list += '<div class="prod-cat">' + esc(u.name) + ' · ' + esc(u.role) + '</div>';
      options += '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>';
    });
    document.getElementById('staff-list').innerHTML = list;
    document.getElementById('reset-user').innerHTML = options;
  });
};

document.getElementById('shop-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/shop', {
    name: document.getElementById('shop-name').value,
    address: document.getElementById('shop-address').value,
    phone: document.getElementById('shop-phone').value,
    stateCode: document.getElementById('shop-state').value,
    gstin: document.getElementById('shop-gstin').value
  }, function (status, res) {
    var msg = document.getElementById('shop-msg');
    if (status === 200) {
      msg.className = 'ok';
      msg.textContent = 'Shop details saved. New invoices use GSTIN ' + res.gstin + '.';
      window.loadShop();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not save shop details';
    }
  });
};

document.getElementById('coupon-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/coupons', {
    code: document.getElementById('coupon-code').value,
    type: document.getElementById('coupon-type').value,
    value: Number(document.getElementById('coupon-value').value),
    minOrder: Number(document.getElementById('coupon-min').value || 0),
    maxDiscount: document.getElementById('coupon-max').value,
    description: document.getElementById('coupon-desc').value,
    active: document.getElementById('coupon-active').checked
  }, function (status, res) {
    var msg = document.getElementById('shop-msg');
    if (status === 201) {
      msg.className = 'ok';
      msg.textContent = 'Coupon ' + res.code + ' saved.';
      window.loadShop();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not save the coupon';
    }
  });
};

document.getElementById('drawer-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/drawer/close', {
    counted: Number(document.getElementById('drawer-counted').value),
    bankedUpi: Number(document.getElementById('drawer-upi').value || 0),
    bankedNeft: Number(document.getElementById('drawer-neft').value || 0),
    note: document.getElementById('drawer-note').value
  }, function (status, res) {
    var msg = document.getElementById('drawer-msg');
    if (status === 201) {
      msg.className = 'ok';
      msg.textContent = 'Drawer closed. Cash variance ' + money(res.variance) +
        ', UPI variance ' + money(res.varianceUpi) + ', NEFT variance ' + money(res.varianceNeft) + '.';
      document.getElementById('drawer-counted').value = '';
      window.loadShop();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not close the drawer';
    }
  });
};

window.startReturn = function (orderId) {
  pendingReturnId = orderId;
  window.apiGet('/api/orders/' + orderId, function (order) {
    if (!order || !order.items) return;
    var html = '';
    order.items.forEach(function (it) {
      var left = Number(it.qty) - Number(it.returnedQty || 0);
      if (left <= 0) return;
      html += '<label class="form-group">' + esc(it.name) + ' (' + left + ' left)' +
        '<input class="return-qty" data-id="' + esc(it.id) + '" type="number" min="0" max="' + left + '" value="0"></label>';
    });
    document.getElementById('return-lines').innerHTML = html || '<p>Nothing left to return.</p>';
    document.getElementById('return-dialog').showModal();
  });
};

document.getElementById('return-dialog').addEventListener('close', function () {
  var dlg = document.getElementById('return-dialog');
  if (dlg.returnValue !== 'confirm' || pendingReturnId == null) return;
  var items = [];
  var inputs = document.querySelectorAll('#return-lines .return-qty');
  for (var i = 0; i < inputs.length; i++) {
    var qty = Number(inputs[i].value);
    if (qty > 0) items.push({ id: Number(inputs[i].getAttribute('data-id')), qty: qty });
  }
  var orderId = pendingReturnId;
  pendingReturnId = null;
  var msg = document.getElementById('orders-action-msg');
  window.apiPost('/api/orders/' + orderId + '/return', { items: items }, function (status, res) {
    if (status === 201) {
      msg.className = 'ok';
      msg.innerHTML = 'Return #' + esc(res.returnNote.id) + ' saved for ' + esc(money(res.returnNote.total)) +
        '. <a href="/returns/' + encodeURIComponent(res.returnNote.id) + '/credit.pdf" target="_blank">Credit note PDF</a>';
      window.showDeskTab('orders');
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Return failed';
    }
  });
});

document.getElementById('supplier-pay-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/supplier-payments', {
    supplierId: Number(document.getElementById('pay-supplier').value),
    amount: Number(document.getElementById('pay-amount').value),
    mode: document.getElementById('pay-mode').value,
    reference: document.getElementById('pay-ref').value
  }, function (status, res) {
    var msg = document.getElementById('bank-msg');
    if (status === 201) {
      msg.className = 'ok';
      msg.textContent = 'Paid ' + res.supplier + ' ' + money(res.amount) + '.';
      window.loadPurchases();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Payment failed';
    }
  });
};

document.getElementById('bank-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/bank-lines', { csv: document.getElementById('bank-csv').value }, function (status, res) {
    var msg = document.getElementById('bank-msg');
    if (status === 201) {
      msg.className = 'ok';
      msg.textContent = 'Imported ' + (res.length || 0) + ' statement lines.';
      document.getElementById('bank-csv').value = '';
      window.loadPurchases();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not import the statement';
    }
  });
};

document.getElementById('bank-match').onclick = function () {
  window.apiPost('/api/bank-lines/match', {}, function (status, res) {
    var msg = document.getElementById('bank-msg');
    if (status === 200) {
      msg.className = 'ok';
      msg.textContent = 'Matched ' + res.matched + ' lines. ' + res.unmatched + ' still unmatched.';
      window.loadPurchases();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not match the statement';
    }
  });
};

document.getElementById('shop-logo').onchange = function () {
  var file = this.files && this.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function () {
    var text = String(reader.result || '');
    var comma = text.indexOf(',');
    window.apiPost('/api/shop/logo', {
      mime: file.type,
      dataBase64: comma === -1 ? text : text.slice(comma + 1)
    }, function (status, res) {
      var msg = document.getElementById('shop-msg');
      if (status === 200) {
        msg.className = 'ok';
        msg.textContent = 'Logo saved. New tax invoices and credit notes use it.';
      } else {
        msg.className = 'err';
        msg.textContent = (res && res.error) || 'Could not save the logo';
      }
    });
  };
  reader.readAsDataURL(file);
};

document.getElementById('print-backup').onclick = function () {
  window.apiPost('/api/auth/backup', {}, function (status, res) {
    var msg = document.getElementById('shop-msg');
    if (status !== 200) {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not create a backup code';
      return;
    }
    var sheet = window.open('', 'backup', 'width=480,height=640');
    if (!sheet) {
      msg.className = 'ok';
      msg.textContent = 'Backup code, shown once: ' + res.code + '. It expires ' + res.expiresAt + '.';
      return;
    }
    sheet.document.write('<!DOCTYPE html><html><body style="font-family:sans-serif;padding:24px"><h1>ShopLedger owner backup</h1><p>This code resets the owner PIN once. After it is used, or after 30 days, it will not work.</p><p style="font-size:28px;letter-spacing:2px">' + res.code + '</p><p>Expires ' + res.expiresAt + '</p></body></html>');
    sheet.document.close();
    sheet.focus();
    sheet.print();
    msg.className = 'ok';
    msg.textContent = 'Backup sent to print. It works once.';
  });
};

document.getElementById('issue-recovery').onclick = function () {
  window.apiPost('/api/auth/recovery', {}, function (status, res) {
    var msg = document.getElementById('shop-msg');
    if (status === 200) {
      msg.className = 'ok';
      msg.textContent = 'New recovery code, shown once: ' + res.recoveryCode + '. The previous code no longer works.';
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not create a recovery code';
    }
  });
};

document.getElementById('staff-form').onsubmit = function (ev) {
  ev.preventDefault();
  window.apiPost('/api/auth/users', {
    name: document.getElementById('staff-name').value,
    role: document.getElementById('staff-role').value,
    pin: document.getElementById('staff-pin').value
  }, function (status, res) {
    var msg = document.getElementById('shop-msg');
    if (status === 201) {
      msg.className = 'ok';
      msg.textContent = res.name + ' added as ' + res.role + '.';
      document.getElementById('staff-name').value = '';
      document.getElementById('staff-pin').value = '';
      window.loadShop();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not add staff';
    }
  });
};

document.getElementById('reset-pin-btn').onclick = function () {
  var id = document.getElementById('reset-user').value;
  window.apiPost('/api/auth/users/' + encodeURIComponent(id) + '/reset-pin', {
    pin: document.getElementById('reset-pin').value
  }, function (status, res) {
    var msg = document.getElementById('shop-msg');
    if (status === 200) {
      msg.className = 'ok';
      msg.textContent = 'PIN reset for ' + res.name + '. Their old sessions are signed out.';
      document.getElementById('reset-pin').value = '';
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not reset the PIN';
    }
  });
};

var pendingEditId = null;

window.startEdit = function (orderId) {
  pendingEditId = orderId;
  window.apiGet('/api/orders/' + orderId, function (order) {
    if (!order || !order.items) return;
    var html = '';
    order.items.forEach(function (it) {
      html += '<label class="form-group">' + esc(it.name) +
        '<input class="edit-qty" data-id="' + esc(it.id) + '" type="number" min="0" value="' + esc(it.qty) + '"></label>';
    });
    document.getElementById('edit-lines').innerHTML = html;
    document.getElementById('edit-dialog').showModal();
  });
};

document.getElementById('edit-dialog').addEventListener('close', function () {
  var dlg = document.getElementById('edit-dialog');
  if (dlg.returnValue !== 'confirm' || pendingEditId == null) return;
  var items = [];
  var inputs = document.querySelectorAll('#edit-lines .edit-qty');
  for (var i = 0; i < inputs.length; i++) {
    var qty = Number(inputs[i].value);
    if (qty > 0) items.push({ id: Number(inputs[i].getAttribute('data-id')), qty: qty });
  }
  var orderId = pendingEditId;
  pendingEditId = null;
  var msg = document.getElementById('orders-action-msg');
  window.apiPost('/api/orders/' + orderId + '/edit', { items: items }, function (status, res) {
    if (status === 200) {
      msg.className = 'ok';
      msg.textContent = 'Pending bill #' + res.id + ' is now ' + money(res.total) + '.';
      window.showDeskTab('orders');
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) || 'Could not edit the bill';
    }
  });
});

window.loadPrintQueue = function () {
  window.apiGet('/api/print-queue', function (jobs) {
    var box = document.getElementById('print-queue');
    if (!box) return;
    if (!jobs || !jobs.length) {
      box.textContent = 'Reprint queue is empty.';
      return;
    }
    var html = 'Waiting to print: ';
    jobs.forEach(function (job) {
      html += '<a class="btn-link" href="/orders/' + encodeURIComponent(job.orderId) + '/invoice.pdf" target="_blank">#' +
        esc(job.orderId) + '</a> <button type="button" class="btn btn-ghost btn-sm" data-print="' + esc(job.orderId) + '">Mark printed</button> ';
    });
    box.innerHTML = html;
    var buttons = box.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].onclick = function () {
        window.apiPost('/api/print-queue/' + encodeURIComponent(this.getAttribute('data-print')) + '/printed', {}, function () {
          window.loadPrintQueue();
        });
      };
    }
  });
};
