var MAP = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw', 'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn',
  'F': 'nnwnwwnnn', 'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww', 'O': 'wnnnwnnwn',
  'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn', 'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn',
  'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw', 'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn',
  'Z': 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '$': 'nwnwnwnnn',
  '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn'
};

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function bars(value) {
  var text = '*' + String(value || '').toUpperCase() + '*';
  var html = '';
  for (var c = 0; c < text.length; c++) {
    var pattern = MAP[text.charAt(c)];
    if (!pattern) return '';
    for (var i = 0; i < pattern.length; i++) {
      var wide = pattern.charAt(i) === 'w';
      var black = i % 2 === 0;
      html += '<i class="' + (black ? 'b' : 's') + (wide ? ' w' : '') + '"></i>';
    }
    html += '<i class="s"></i>';
  }
  return html;
}

exports.labelsHtml = function (product, copies, shopName) {
  var code = String(product.barcode || product.sku || '').toUpperCase();
  var drawn = bars(code);
  if (!drawn) {
    return '<!DOCTYPE html><html><body><p>Barcode ' + esc(code) + ' uses a character Code 39 cannot print. Use letters, digits, and - . $ / + %.</p></body></html>';
  }
  var sheet = '';
  for (var i = 0; i < copies; i++) {
    sheet += '<article class="label"><div class="bars">' + drawn + '</div><strong>' + esc(code) + '</strong><div>' + esc(product.name) + '</div><div>' + esc(shopName || '') + '</div></article>';
  }
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Labels ' + esc(code) + '</title><style>' +
    'body{font-family:sans-serif;margin:16px} .sheet{display:flex;flex-wrap:wrap;gap:8px}' +
    '.label{width:48mm;height:28mm;border:1px solid #111;padding:2mm;box-sizing:border-box;text-align:center;font-size:11px}' +
    '.bars{height:14mm;display:flex;align-items:stretch;justify-content:center}' +
    '.bars i{display:inline-block;height:100%} .b{background:#111} .s{background:#fff} .w{width:1.6px} .bars i:not(.w){width:0.6px}' +
    '@media print{.label{break-inside:avoid}}' +
    '</style></head><body><p>' + esc(product.name) + ' · ' + copies + ' labels. The counter accepts this code from a scanner.</p><div class="sheet">' +
    sheet + '</div><script>window.print()</script></body></html>';
};

exports.canEncode = function (value) {
  return bars(value) !== '';
};
