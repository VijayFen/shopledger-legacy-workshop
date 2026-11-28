var shop = require('./shop');
var pricing = require('./pricing');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function gstDate(display) {
  var parts = String(display || '').split('/');
  if (parts.length !== 3) return String(display || '');
  return parts[0] + '-' + parts[1] + '-' + parts[2];
}

function periodOf(display) {
  var parts = String(display || '').split('/');
  if (parts.length !== 3) return '';
  return parts[1] + parts[2];
}

function posOf(info) {
  var gstin = info.gstin || '';
  if (/^\d{2}/.test(gstin)) return gstin.slice(0, 2);
  var code = String(info.stateCode || '');
  var match = code.match(/\d{2}/);
  return match ? match[0] : '27';
}

function lineGroups(order) {
  var totals = pricing.computeTotals(order.items || [], order.coupon, {
    useStoredDiscount: true,
    storedDiscount: order.discount
  });
  var groups = {};
  (totals.lines || []).forEach(function (line) {
    var rate = Number(line.gstPercent || 0);
    if (!groups[rate]) groups[rate] = { txval: 0, tax: 0 };
    groups[rate].txval = round2(groups[rate].txval + Number(line.taxable || 0));
    groups[rate].tax = round2(groups[rate].tax + Number(line.tax || 0));
  });
  return groups;
}

exports.build = function (db, fp) {
  var info = shop.view(db);
  if (info.gstinIsPlaceholder) {
    return { ok: false, error: 'Save the shop GSTIN from the certificate before preparing a filing file. The sample GSTIN cannot be filed.' };
  }
  var period = String(fp || '').replace(/\D/g, '');
  if (period && !/^\d{6}$/.test(period)) return { ok: false, error: 'Filing period must be MMYYYY, for example 032022' };
  var pos = posOf(info);
  var b2bMap = {};
  var b2cs = {};
  var cdnr = {};
  var cdnur = {};

  (db.orders || []).forEach(function (order) {
    if (order.status === 'cancelled') return;
    var when = periodOf(order.date);
    if (period && when !== period) return;
    var groups = lineGroups(order);
    var rates = Object.keys(groups);
    if (order.customerGstin) {
      if (!b2bMap[order.customerGstin]) b2bMap[order.customerGstin] = [];
      b2bMap[order.customerGstin].push({
        inum: 'INV-' + order.id,
        idt: gstDate(order.date),
        val: Number(order.total || 0),
        pos: pos,
        rchrg: 'N',
        inv_typ: 'R',
        itms: rates.map(function (rate, idx) {
          var half = round2(groups[rate].tax / 2);
          return {
            num: idx + 1,
            itm_det: {
              rt: Number(rate),
              txval: groups[rate].txval,
              iamt: 0,
              camt: half,
              samt: round2(groups[rate].tax - half),
              csamt: 0
            }
          };
        })
      });
    } else {
      rates.forEach(function (rate) {
        var key = rate;
        if (!b2cs[key]) b2cs[key] = { sply_ty: 'INTRA', rt: Number(rate), typ: 'OE', pos: pos, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        var half = round2(groups[rate].tax / 2);
        b2cs[key].txval = round2(b2cs[key].txval + groups[rate].txval);
        b2cs[key].camt = round2(b2cs[key].camt + half);
        b2cs[key].samt = round2(b2cs[key].samt + (groups[rate].tax - half));
      });
    }
  });

  (db.returns || []).forEach(function (note) {
    var when = periodOf(note.date);
    if (period && when !== period) return;
    var order = null;
    (db.orders || []).forEach(function (entry) {
      if (entry.id === note.orderId) order = entry;
    });
    var noteBody = {
      nt_num: 'CN-' + note.id,
      nt_dt: gstDate(note.date),
      ntty: 'C',
      val: Number(note.total || 0),
      pos: pos,
      rchrg: 'N',
      inv_typ: 'R',
      itms: [{
        num: 1,
        itm_det: {
          rt: 0,
          txval: Number(note.subtotal || 0),
          iamt: 0,
          camt: round2(Number(note.tax || 0) / 2),
          samt: round2(Number(note.tax || 0) / 2),
          csamt: 0
        }
      }]
    };
    if (order && order.customerGstin) {
      if (!cdnr[order.customerGstin]) cdnr[order.customerGstin] = [];
      cdnr[order.customerGstin].push(noteBody);
    } else {
      var key = '0';
      if (!cdnur[key]) cdnur[key] = [];
      noteBody.typ = 'B2CS';
      cdnur[key].push(noteBody);
    }
  });

  return {
    ok: true,
    payload: {
      gstin: info.gstin,
      fp: period || '',
      gt: 0,
      cur_gt: 0,
      b2b: Object.keys(b2bMap).map(function (ctin) { return { ctin: ctin, inv: b2bMap[ctin] }; }),
      b2cs: Object.keys(b2cs).map(function (key) { return b2cs[key]; }),
      cdnr: Object.keys(cdnr).map(function (ctin) { return { ctin: ctin, nt: cdnr[ctin] }; }),
      cdnur: Object.keys(cdnur).reduce(function (list, key) { return list.concat(cdnur[key]); }, [])
    }
  };
};
