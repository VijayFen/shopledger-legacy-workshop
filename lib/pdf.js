var shop = require('./shop');

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function money(n) {
  return 'Rs ' + Number(n || 0).toFixed(2);
}

function clip(s, n) {
  s = String(s == null ? '' : s);
  return s.length > n ? s.slice(0, n - 1) + '.' : s;
}

function finish(commands) {
  var objects = [];
  objects.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n');
  objects.push('2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj\n');
  objects.push('3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj\n');
  objects.push('4 0 obj << /Length ' + Buffer.byteLength(commands) + ' >> stream\n' + commands + '\nendstream endobj\n');
  objects.push('5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n');
  objects.push('6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n');
  var body = '%PDF-1.4\n';
  var offsets = [0];
  objects.forEach(function (obj) {
    offsets.push(Buffer.byteLength(body));
    body += obj;
  });
  var xref = Buffer.byteLength(body);
  body += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (var i = 1; i < offsets.length; i++) {
    body += ('0000000000' + offsets[i]).slice(-10) + ' 00000 n \n';
  }
  body += 'trailer << /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(body);
}

function text(size, x, y, value) {
  return 'BT /F1 ' + size + ' Tf 1 0 0 1 ' + x + ' ' + y + ' Tm (' + esc(value) + ') Tj ET\n';
}

function bold(size, x, y, value) {
  return 'BT /F2 ' + size + ' Tf 1 0 0 1 ' + x + ' ' + y + ' Tm (' + esc(value) + ') Tj ET\n';
}

function initialsOf(name) {
  var parts = String(name || 'SL').trim().split(/\s+/).filter(Boolean);
  var letters = parts.slice(0, 2).map(function (part) { return part.charAt(0).toUpperCase(); }).join('');
  return letters || 'SL';
}

function rule(y) {
  return '0.4 w 40 ' + y + ' m 555 ' + y + ' l S\n';
}

function headerBlock(info, title, numberLabel, party) {
  var cmds = '';
  cmds += '0.11 0.23 0.38 rg 28 756 539 70 re f\n';
  cmds += '0.93 0.61 0.16 rg 42 770 36 36 re f\n';
  cmds += '1 1 1 rg\n';
  cmds += bold(12, 48, 784, initialsOf(info.name));
  cmds += bold(15, 88, 798, clip(info.name, 32));
  cmds += text(9, 88, 782, clip(info.address, 52));
  cmds += text(9, 88, 768, 'GSTIN ' + info.gstin + (info.gstinIsPlaceholder ? ' SAMPLE' : '') + '  ' + info.stateCode);
  cmds += bold(13, 390, 798, title);
  cmds += text(9, 390, 782, numberLabel);
  cmds += '0 0 0 rg\n';
  cmds += text(10, 40, 736, party);
  cmds += rule(726);
  cmds += bold(8, 40, 712, '#');
  cmds += bold(8, 58, 712, 'Item');
  cmds += bold(8, 280, 712, 'HSN');
  cmds += bold(8, 340, 712, 'Qty');
  cmds += bold(8, 390, 712, 'Rate');
  cmds += bold(8, 460, 712, 'GST');
  cmds += bold(8, 510, 712, 'Amount');
  cmds += rule(706);
  return cmds;
}

function tableRows(rows, startY) {
  var cmds = '';
  var y = startY;
  rows.forEach(function (row, idx) {
    if (y < 120) return;
    cmds += text(9, 40, y, String(idx + 1));
    cmds += text(9, 58, y, clip(row.name, 34));
    cmds += text(9, 280, y, String(row.hsn || ''));
    cmds += text(9, 340, y, String(row.qty));
    cmds += text(9, 390, y, money(row.price));
    cmds += text(9, 460, y, (row.gstPercent || 0) + '%');
    cmds += text(9, 510, y, money(row.line));
    y -= 16;
    cmds += rule(y + 12);
  });
  return { cmds: cmds, y: y };
}

exports.render = function (db, order, figures) {
  var info = shop.view(db);
  var party = 'Bill to: ' + (order.customer || 'Walk-in') +
    (order.customerGstin ? '  GSTIN ' + order.customerGstin : '') +
    '   Pay: ' + String(order.paymentMode || '').toUpperCase();
  var cmds = headerBlock(info, 'TAX INVOICE', 'INV-' + order.id + '  ' + order.date, party);
  var table = tableRows(figures.rows || [], 688);
  cmds += table.cmds;
  var y = Math.min(table.y, 694) - 8;
  cmds += text(10, 340, y, 'Subtotal ' + money(figures.subtotal));
  cmds += text(10, 340, y - 14, 'Discount ' + money(figures.discount));
  cmds += text(10, 340, y - 28, 'CGST ' + money(figures.cgst) + '   SGST ' + money(figures.sgst));
  cmds += bold(12, 340, y - 46, 'Total ' + money(figures.total));
  cmds += text(8, 40, 48, 'Computer-generated tax invoice. Intra-state supply, CGST and SGST.');
  if (Number(order.returnedTotal || 0) > 0) {
    cmds += text(10, 40, y - 46, 'Already returned ' + money(order.returnedTotal));
  }
  return finish(cmds);
};

exports.credit = function (db, note) {
  var info = shop.view(db);
  var rows = (note.items || []).map(function (it) {
    return {
      name: it.name,
      hsn: it.hsn,
      qty: it.qty,
      price: it.price,
      gstPercent: it.gstRate ? (it.gstRate > 1 ? it.gstRate : Math.round(it.gstRate * 100)) : '',
      line: Number(it.price) * Number(it.qty)
    };
  });
  var cmds = headerBlock(
    info,
    'CREDIT NOTE',
    'CN-' + note.id + '  against INV-' + note.orderId + '  ' + note.date,
    'Customer: ' + (note.customer || 'Walk-in')
  );
  var table = tableRows(rows, 688);
  cmds += table.cmds;
  var y = table.y - 8;
  cmds += text(10, 340, y, 'Taxable ' + money(note.subtotal));
  cmds += text(10, 340, y - 14, 'GST ' + money(note.tax));
  cmds += bold(12, 340, y - 32, 'Credit total ' + money(note.total));
  cmds += text(8, 40, 48, 'Credit note against the original tax invoice. Stock has been returned.');
  return finish(cmds);
};
