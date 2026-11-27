const PDFDocument = require('pdfkit');
const db = require('../db/db');
const { SELLER } = require('../config');

const rs = (p) => (p / 100).toFixed(2); // display-kku mattum

function getInvoiceData(invoiceId) {
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!invoice) return null;
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(invoice.customer_id);
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(invoice.order_id);
  const items = db
    .prepare(
      `SELECT ii.*, i.name
       FROM invoice_items ii JOIN items i ON i.id = ii.product_item_id
       WHERE ii.invoice_id = ?`
    )
    .all(invoiceId);
  return { invoice, customer, order, items };
}

const COLS = [
  { label: 'Item', x: 40, w: 150 },
  { label: 'HSN', x: 190, w: 60 },
  { label: 'Qty', x: 250, w: 40, align: 'right' },
  { label: 'Rate', x: 290, w: 55, align: 'right' },
  { label: 'Taxable', x: 345, w: 65, align: 'right' },
  { label: 'GST %', x: 410, w: 40, align: 'right' },
  { label: 'Tax', x: 450, w: 105, align: 'right' },
];

function drawRow(doc, y, values, bold) {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
  COLS.forEach((c, i) => {
    doc.text(String(values[i]), c.x, y, { width: c.w, align: c.align || 'left' });
  });
}

function writeInvoicePdf(data, stream) {
  const { invoice, customer, items } = data;
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.pipe(stream);

  // Seller
  doc.font('Helvetica-Bold').fontSize(16).text(SELLER.name, 40, 40);
  doc.font('Helvetica').fontSize(9).text(SELLER.address).text('GSTIN: ' + SELLER.gstin);

  doc.font('Helvetica-Bold').fontSize(14).text('TAX INVOICE', 40, 95, { width: 515, align: 'center' });

  // Invoice details (left) and buyer (right)
  doc.font('Helvetica').fontSize(10);
  doc.text('Invoice No: ' + invoice.invoice_no, 40, 125);
  doc.text('Date: ' + invoice.invoice_date);
  doc.text('Place of supply: ' + invoice.place_of_supply);

  doc.font('Helvetica-Bold').text('Bill to:', 320, 125);
  doc.font('Helvetica').text(customer.name, 320);
  doc.text('State: ' + customer.state, 320);
  if (customer.gstin) doc.text('GSTIN: ' + customer.gstin, 320);

  // Table
  let y = 190;
  doc.moveTo(40, y - 4).lineTo(555, y - 4).stroke();
  drawRow(doc, y, COLS.map((c) => c.label), true);
  y += 16;
  doc.moveTo(40, y - 2).lineTo(555, y - 2).stroke();

  items.forEach((it) => {
    if (y > 740) { doc.addPage(); y = 40; }
    const tax = it.cgst_paise + it.sgst_paise + it.igst_paise;
    drawRow(doc, y, [
      it.name, it.hsn_code, it.qty, rs(it.price_paise),
      rs(it.taxable_paise), it.gst_rate_percent + '%', rs(tax),
    ], false);
    y += 18;
  });
  doc.moveTo(40, y).lineTo(555, y).stroke();
  y += 10;

  // Totals
  const line = (label, value, bold) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    doc.text(label, 345, y, { width: 110, align: 'right' });
    doc.text(value, 455, y, { width: 100, align: 'right' });
    y += 16;
  };
  line('Taxable value', rs(invoice.taxable_paise));
  if (invoice.igst_paise > 0) {
    line('IGST', rs(invoice.igst_paise));
  } else {
    line('CGST', rs(invoice.cgst_paise));
    line('SGST', rs(invoice.sgst_paise));
  }
  line('Total (Rs.)', rs(invoice.total_paise), true);

  doc.font('Helvetica').fontSize(8).text('This is a computer generated invoice.', 40, y + 30);
  doc.end();
}

module.exports = { getInvoiceData, writeInvoicePdf };