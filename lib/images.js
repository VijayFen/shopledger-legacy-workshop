var zlib = require('zlib');

function jpegSize(buf) {
  if (buf[0] !== 0xFF || buf[1] !== 0xD8) throw new Error('jpeg');
  var i = 2;
  while (i + 8 < buf.length) {
    if (buf[i] !== 0xFF) throw new Error('jpeg');
    var marker = buf[i + 1];
    if (marker === 0xD8 || marker === 0xD9) { i += 2; continue; }
    var len = buf.readUInt16BE(i + 2);
    if (marker === 0xC0 || marker === 0xC2) {
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    }
    i += 2 + len;
  }
  throw new Error('jpeg');
}

function paeth(left, up, ul) {
  var p = left + up - ul;
  var pa = Math.abs(p - left);
  var pb = Math.abs(p - up);
  var pc = Math.abs(p - ul);
  if (pa <= pb && pa <= pc) return left;
  if (pb <= pc) return up;
  return ul;
}

function decodePng(buf) {
  var sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.slice(0, 8).equals(sig)) throw new Error('png');
  var width = 0;
  var height = 0;
  var color = 0;
  var idat = [];
  var pos = 8;
  while (pos + 8 <= buf.length) {
    var len = buf.readUInt32BE(pos);
    var type = buf.slice(pos + 4, pos + 8).toString('ascii');
    var data = buf.slice(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data.length !== 13 || data[8] !== 8 || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) throw new Error('png');
      color = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  var bpp = color === 6 ? 4 : color === 2 ? 3 : color === 0 ? 1 : 0;
  if (!bpp || !width || !height || width > 2000 || height > 2000) throw new Error('png');
  var expectedSize = height * (width * bpp + 1);
  var raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: expectedSize });
  if (raw.length !== expectedSize) throw new Error('png');
  var stride = width * bpp;
  var rgb = Buffer.alloc(width * height * 3);
  var cursor = 0;
  var prev = Buffer.alloc(stride);
  for (var y = 0; y < height; y++) {
    var filter = raw[cursor++];
    var row = Buffer.from(raw.slice(cursor, cursor + stride));
    cursor += stride;
    for (var i = 0; i < stride; i++) {
      var left = i >= bpp ? row[i - bpp] : 0;
      var up = prev[i];
      var ul = i >= bpp ? prev[i - bpp] : 0;
      if (filter === 1) row[i] = (row[i] + left) & 255;
      else if (filter === 2) row[i] = (row[i] + up) & 255;
      else if (filter === 3) row[i] = (row[i] + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) row[i] = (row[i] + paeth(left, up, ul)) & 255;
    }
    for (var x = 0; x < width; x++) {
      var o = y * width * 3 + x * 3;
      if (color === 0) rgb[o] = rgb[o + 1] = rgb[o + 2] = row[x];
      else if (color === 2) {
        rgb[o] = row[x * 3]; rgb[o + 1] = row[x * 3 + 1]; rgb[o + 2] = row[x * 3 + 2];
      } else {
        var a = row[x * 4 + 3] / 255;
        rgb[o] = Math.round(row[x * 4] * a + 255 * (1 - a));
        rgb[o + 1] = Math.round(row[x * 4 + 1] * a + 255 * (1 - a));
        rgb[o + 2] = Math.round(row[x * 4 + 2] * a + 255 * (1 - a));
      }
    }
    prev = row;
  }
  return { width: width, height: height, data: zlib.deflateSync(rgb), filter: 'FlateDecode', mime: 'image/png' };
}

exports.prepare = function (dataBase64, mime) {
  if (!dataBase64) return { ok: false, error: 'Choose a logo image' };
  var cleaned = String(dataBase64).replace(/^data:[^,]+,/, '');
  var buf;
  try { buf = Buffer.from(cleaned, 'base64'); } catch (err) { buf = Buffer.alloc(0); }
  if (!buf.length || buf.length > 150000) return { ok: false, error: 'Logo must be a JPEG or PNG under 150 KB' };
  try {
    if (buf[0] === 0xFF && buf[1] === 0xD8) {
      var size = jpegSize(buf);
      return { ok: true, base64: buf.toString('base64'), mime: 'image/jpeg', image: { width: size.width, height: size.height, data: buf, filter: 'DCTDecode', mime: 'image/jpeg' } };
    }
    var png = decodePng(buf);
    return { ok: true, base64: buf.toString('base64'), mime: 'image/png', image: png };
  } catch (err) {
    return { ok: false, error: 'Use a JPEG, or a non-interlaced PNG' };
  }
};
