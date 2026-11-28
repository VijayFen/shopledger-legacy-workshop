var express = require('express');
var bodyParser = require('body-parser');
var path = require('path');

var config = require('./config');
var store = require('./lib/store');
var orders = require('./lib/orders');
var invoice = require('./lib/invoice');
var auth = require('./lib/auth');
var shop = require('./lib/shop');
var pdf = require('./lib/pdf');

var productRoutes = require('./routes/products');
var orderRoutes = require('./routes/orders');
var customerRoutes = require('./routes/customers');
var reportRoutes = require('./routes/reports');
var authRoutes = require('./routes/auth');
var deskRoutes = require('./routes/desk');

var app = express();
// A 150,000-byte logo expands to 200,000 bytes in base64.
app.post('/api/shop/logo', bodyParser.json({ limit: '210kb' }));
app.use(bodyParser.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', authRoutes);
app.use('/api', auth.guard);
app.use('/api', productRoutes);
app.use('/api', orderRoutes);
app.use('/api', customerRoutes);
app.use('/api', reportRoutes);
app.use('/api', deskRoutes);

app.get('/orders/:id/invoice', auth.guardPage, function (req, res) {
  var db = store.read();
  var o = orders.get(db, req.params.id);
  if (!o) return res.status(404).send('Order not found');
  res.send(invoice.render(o, shop.view(db)));
});

app.get('/orders/:id/invoice.pdf', auth.guardPage, function (req, res) {
  var db = store.read();
  var o = orders.get(db, req.params.id);
  if (!o) return res.status(404).send('Order not found');
  var figures = invoice.computeInvoiceFigures(o);
  var body = pdf.render(db, o, figures);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="INV-' + o.id + '.pdf"');
  res.send(body);
});

app.get('/returns/:id/credit.pdf', auth.guardPage, function (req, res) {
  var db = store.read();
  var note = null;
  (db.returns || []).forEach(function (entry) {
    if (entry.id == req.params.id) note = entry;
  });
  if (!note) return res.status(404).send('Credit note not found');
  var body = pdf.credit(db, note);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="CN-' + note.id + '.pdf"');
  res.send(body);
});

app.use(function (err, req, res, next) {
  if (res.headersSent) return next(err);
  var status = err.status || err.statusCode || 500;
  if (err.type === 'entity.parse.failed') status = 400;
  if (status >= 500) console.error(err);
  var message = err.expose ? err.message : (status === 400 ? 'Request could not be read' : 'Unexpected server error');
  res.status(status).json({ error: message });
});

if (require.main === module) {
  app.listen(config.port, function () {
    console.log('ShopLedger listening on http://localhost:' + config.port);
  });
}

module.exports = app;
