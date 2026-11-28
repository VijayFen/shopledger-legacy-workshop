var shopLib = require('./shop');
var images = require('./images');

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

function asBuf(part) {
  return Buffer.isBuffer(part) ? part : Buffer.from(part);
}

function finish(pages, image) {
  var objects = [];
  function push(parts) { objects.push(Buffer.concat(parts.map(asBuf))); }
  var firstPage = image ? 6 : 5;
  var kids = [];
  for (var p = 0; p < pages.length; p++) kids.push((firstPage + p * 2) + ' 0 R');
  push(['1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n']);
  push(['2 0 obj << /Type /Pages /Count ' + pages.length + ' /Kids [' + kids.join(' ') + '] >> endobj\n']);
  push(['3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n']);
  push(['4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n']);
  if (image) {
    push([
      '5 0 obj << /Type /XObject /Subtype /Image /Width ' + image.width + ' /Height ' + image.height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /' + image.filter + ' /Length ' + image.data.length + ' >> stream\n',
      image.data,
      '\nendstream endobj\n'
    ]);
  }
  pages.forEach(function (commands, idx) {
    var pageObj = firstPage + idx * 2;
    var contentObj = pageObj + 1;
    var resources = '/Font << /F1 3 0 R /F2 4 0 R >>';
    if (image) resources += ' /XObject << /Im0 5 0 R >>';
    push([pageObj + ' 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ' + contentObj + ' 0 R /Resources << ' + resources + ' >> >> endobj\n']);
    push([contentObj + ' 0 obj << /Length ' + Buffer.byteLength(commands) + ' >> stream\n' + commands + '\nendstream endobj\n']);
  });
  var chunks = [Buffer.from('%PDF-1.4\n')];
  var offsets = [0];
  objects.forEach(function (obj) {
    offsets.push(chunks.reduce(function (sum, chunk) { return sum + chunk.length; }, 0));
    chunks.push(obj);
  });
  var xrefAt = chunks.reduce(function (sum, chunk) { return sum + chunk.length; }, 0);
  var xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (var i = 1; i < offsets.length; i++) xref += ('0000000000' + offsets[i]).slice(-10) + ' 00000 n \n';
  xref += 'trailer << /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF';
  chunks.push(Buffer.from(xref));
  return Buffer.concat(chunks);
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

function headerBlock(info, title, numberLabel, party, image) {
  var cmds = '';
  cmds += '0.11 0.23 0.38 rg 28 756 539 70 re f\n';
  if (image) cmds += 'q 36 0 0 36 42 770 cm /Im0 Do Q\n';
  else cmds += '0.93 0.61 0.16 rg 42 770 36 36 re f\n';
  cmds += '1 1 1 rg\n';
  if (!image) cmds += bold(12, 48, 784, initialsOf(info.name));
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

function logoFor(db) {
  var row = (db && db.shop) || {};
  if (!row.logoBase64) return null;
  var prepared = images.prepare(row.logoBase64, row.logoMime);
  return prepared.ok ? prepared.image : null;
}

function oneRow(row, idx, y) {
  var cmds = '';
  cmds += text(9, 40, y, String(idx + 1));
  cmds += text(9, 58, y, clip(row.name, 34));
  cmds += text(9, 280, y, String(row.hsn || ''));
  cmds += text(9, 340, y, String(row.qty));
  cmds += text(9, 390, y, money(row.price));
  cmds += text(9, 460, y, (row.gstPercent || 0) + '%');
  cmds += text(9, 510, y, money(row.line));
  cmds += rule(y - 4);
  return cmds;
}

function paginate(info, image, title, numberLabel, party, rows, summary) {
  var pages = [];
  var index = 0;
  var pageNo = 1;
  while (pageNo < 40) {
    var cmds = headerBlock(info, title, numberLabel + '  page ' + pageNo, party, image);
    var y = 688;
    while (index < rows.length && y > 150) {
      cmds += oneRow(rows[index], index, y);
      y -= 16;
      index++;
    }
    if (index >= rows.length) {
      if (y < 120) {
        pages.push(cmds);
        pageNo++;
        cmds = headerBlock(info, title, numberLabel + '  page ' + pageNo, party, image);
        y = 688;
      }
      summary.forEach(function (line) {
        cmds += (line.bold ? bold(line.size, 330, y, line.text) : text(line.size, 330, y, line.text));
        y -= 16;
      });
      cmds += text(8, 40, 42, 'Computer-generated. Intra-state supply shows CGST and SGST.');
      pages.push(cmds);
      break;
    }
    pages.push(cmds);
    pageNo++;
  }
  return finish(pages, image);
}

exports.render = function (db, order, figures) {
  var info = shopLib.view(db);
  var party = 'Bill to: ' + (order.customer || 'Walk-in') +
    (order.customerGstin ? '  GSTIN ' + order.customerGstin : '') +
    '   Pay: ' + String(order.paymentMode || '').toUpperCase();
  var summary = [
    { size: 10, text: 'Subtotal ' + money(figures.subtotal) },
    { size: 10, text: 'Discount ' + money(figures.discount) },
    { size: 10, text: 'Taxable ' + money(figures.taxable) },
    { size: 10, text: 'CGST ' + money(figures.cgst) },
    { size: 10, text: 'SGST ' + money(figures.sgst) },
    { size: 12, bold: true, text: 'Total ' + money(figures.total) }
  ];
  if (Number(order.returnedTotal || 0) > 0) summary.push({ size: 10, text: 'Returned ' + money(order.returnedTotal) });
  return paginate(info, logoFor(db), 'TAX INVOICE', 'INV-' + order.id + '  ' + order.date, party, figures.rows || [], summary);
};

exports.credit = function (db, note) {
  var info = shopLib.view(db);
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
  return paginate(info, logoFor(db), 'CREDIT NOTE', 'CN-' + note.id + '  against INV-' + note.orderId + '  ' + note.date, 'Customer: ' + (note.customer || 'Walk-in'), rows, [
    { size: 10, text: 'Taxable ' + money(note.subtotal) },
    { size: 10, text: 'GST ' + money(note.tax) },
    { size: 12, bold: true, text: 'Credit total ' + money(note.total) }
  ]);
};
