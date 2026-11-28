// Date utilities for ShopLedger (Indian DD/MM/YYYY format)

function pad2(n) {
  return ('0' + n).slice(-2);
}

exports.today = function () {
  var d = new Date();
  return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
};

// Accepts DD/MM/YYYY or YYYY-MM-DD and returns YYYYMMDD for chronological compare.
// String compare on DD/MM/YYYY puts 28/02 after 01/03 and breaks date filters.
exports.toSortKey = function (str) {
  if (!str) return '';
  var s = String(str).trim();
  var y;
  var m;
  var d;
  if (s.indexOf('-') !== -1) {
    var iso = s.split('-');
    if (iso.length !== 3) return '';
    y = iso[0];
    m = iso[1];
    d = iso[2];
  } else {
    var dmy = s.split('/');
    if (dmy.length !== 3) return '';
    d = dmy[0];
    m = dmy[1];
    y = dmy[2];
  }
  if (!/^\d{4}$/.test(y)) return '';
  var month = parseInt(m, 10);
  var day = parseInt(d, 10);
  if (!month || !day || month > 12 || day > 31) return '';
  return y + pad2(month) + pad2(day);
};

// Kept for callers that want a display date. Comparison must use toSortKey.
exports.normalizeDateKey = function (str) {
  var key = exports.toSortKey(str);
  if (!key) return '';
  return key.slice(6, 8) + '/' + key.slice(4, 6) + '/' + key.slice(0, 4);
};

exports.getFiscalYear = function (dateStr) {
  var s = exports.normalizeDateKey(dateStr);
  var parts = s.split('/');
  if (parts.length !== 3) return 'FY21-22';
  var month = parseInt(parts[1], 10);
  var year = parseInt(parts[2], 10);
  if (month >= 4) {
    return 'FY' + String(year).slice(-2) + '-' + String(year + 1).slice(-2);
  }
  return 'FY' + String(year - 1).slice(-2) + '-' + String(year).slice(-2);
};
