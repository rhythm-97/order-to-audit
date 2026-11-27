const express = require('express');
const crypto = require('crypto');
const { requireRole } = require('../middleware/auth');
const { SESSION_SECRET } = require('../config');
const { getInvoiceData, writeInvoicePdf } = require('../services/invoicePdf');

const router = express.Router();

// Signed link: invoice id + expiry-a HMAC-aala sign pannrom
const sign = (id, exp) =>
  crypto.createHmac('sha256', SESSION_SECRET).update(`${id}.${exp}`).digest('hex');

function validSignature(id, exp, sig) {
  if (!/^\d+$/.test(String(exp)) || Number(exp) < Date.now() / 1000) return false;
  const a = Buffer.from(sign(id, exp));
  const b = Buffer.from(String(sig));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sendPdf(res, data) {
  const safeName = data.invoice.invoice_no.replace(/[^A-Za-z0-9_-]/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${safeName}.pdf"`);
  writeInvoicePdf(data, res);
}

// Login pannina users-ku PDF (salesman-ku own order invoice mattum)
router.get(
  '/api/invoices/:id/pdf',
  requireRole('admin', 'accountant', 'owner', 'salesman'),
  (req, res) => {
    const data = getInvoiceData(Number(req.params.id));
    if (!data) return res.status(404).json({ error: 'Invoice not found' });

    const user = req.session.user;
    if (user.role === 'salesman' && data.order.salesman_id !== user.id) {
      return res.status(403).json({ error: 'Not your invoice' });
    }
    sendPdf(res, data);
  }
);

// Admin share link generate pannum (7 days valid)
router.get('/api/invoices/:id/share-link', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!getInvoiceData(id)) return res.status(404).json({ error: 'Invoice not found' });

  const exp = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
  const url = `${req.protocol}://${req.get('host')}/share/invoice/${id}?exp=${exp}&sig=${sign(id, exp)}`;
  res.json({ url });
});

// Customer open panna: login venaam, signature mattum check
router.get('/share/invoice/:id', (req, res) => {
  const id = Number(req.params.id);
  const { exp, sig } = req.query;
  if (!validSignature(id, exp, sig)) {
    return res.status(403).send('Invalid or expired link');
  }
  const data = getInvoiceData(id);
  if (!data) return res.status(404).send('Invoice not found');
  sendPdf(res, data);
});

module.exports = router;