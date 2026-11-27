const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const { rupees, toCsv } = require('../utils/report');

const router = express.Router();
// Read-only roles. Salesman and production-ku reports illa.
router.use(requireRole('admin', 'accountant', 'owner'));

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// Default: indha maadham 1-aam thethi la irundhu inniku varai
function dateRange(query) {
  const d = db.prepare("SELECT date('now','start of month') AS f, date('now') AS t").get();
  return {
    from: isDate(query.from) ? query.from : d.f,
    to: isDate(query.to) ? query.to : d.t,
  };
}

function sendCsv(res, name, headers, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  res.send(toCsv(headers, rows));
}

// ---------- Sales register ----------
router.get('/sales-register', (req, res) => {
  const { from, to } = dateRange(req.query);

  const rows = db
    .prepare(
      `SELECT i.invoice_no, i.invoice_date, c.name AS customer, c.gstin, i.place_of_supply,
              i.taxable_paise, i.cgst_paise, i.sgst_paise, i.igst_paise, i.total_paise, i.status
       FROM invoices i JOIN customers c ON c.id = i.customer_id
       WHERE i.invoice_date BETWEEN ? AND ?
       ORDER BY i.invoice_date, i.id`
    )
    .all(from, to);

  // Totals-la cancelled invoices serkka maatom
  const totals = { taxable_paise: 0, cgst_paise: 0, sgst_paise: 0, igst_paise: 0, total_paise: 0 };
  rows
    .filter((r) => r.status === 'posted')
    .forEach((r) => {
      for (const k of Object.keys(totals)) totals[k] += r[k];
    });

  if (req.query.format === 'csv') {
    const headers = [
      'Invoice No', 'Date', 'Customer', 'GSTIN', 'Place of supply',
      'Taxable', 'CGST', 'SGST', 'IGST', 'Total', 'Status',
    ];
    const data = rows.map((r) => [
      r.invoice_no, r.invoice_date, r.customer, r.gstin, r.place_of_supply,
      rupees(r.taxable_paise), rupees(r.cgst_paise), rupees(r.sgst_paise),
      rupees(r.igst_paise), rupees(r.total_paise), r.status,
    ]);
    data.push([
      'TOTAL (posted invoices)', '', '', '', '',
      rupees(totals.taxable_paise), rupees(totals.cgst_paise), rupees(totals.sgst_paise),
      rupees(totals.igst_paise), rupees(totals.total_paise), '',
    ]);
    return sendCsv(res, `sales-register_${from}_to_${to}`, headers, data);
  }

  res.json({ from, to, rows, totals });
});
// ---------- GST summary (GSTR-1 / GSTR-3B shape) ----------
router.get('/gst-summary', (req, res) => {
  const { from, to } = dateRange(req.query);

  // Posted invoices mattum (cancelled serkka maatom)
  const base = `FROM invoice_items ii
                JOIN invoices i ON i.id = ii.invoice_id
                JOIN customers c ON c.id = i.customer_id
                WHERE i.status = 'posted' AND i.invoice_date BETWEEN ? AND ?`;

  // GSTR-1 B2B: GSTIN irukkura customers, invoice-wise + rate-wise
  const b2b = db
    .prepare(
      `SELECT c.gstin, c.name AS customer, i.invoice_no, i.invoice_date,
              i.total_paise AS invoice_value_paise, i.place_of_supply, ii.gst_rate_percent AS rate,
              SUM(ii.taxable_paise) AS taxable_paise, SUM(ii.igst_paise) AS igst_paise,
              SUM(ii.cgst_paise) AS cgst_paise, SUM(ii.sgst_paise) AS sgst_paise
       ${base} AND c.gstin IS NOT NULL AND c.gstin != ''
       GROUP BY i.id, ii.gst_rate_percent ORDER BY i.invoice_date, i.id`
    )
    .all(from, to);

  // GSTR-1 B2C: GSTIN illa customers, state + rate-wise
  const b2c = db
    .prepare(
      `SELECT i.place_of_supply, ii.gst_rate_percent AS rate,
              SUM(ii.taxable_paise) AS taxable_paise, SUM(ii.igst_paise) AS igst_paise,
              SUM(ii.cgst_paise) AS cgst_paise, SUM(ii.sgst_paise) AS sgst_paise
       ${base} AND (c.gstin IS NULL OR c.gstin = '')
       GROUP BY i.place_of_supply, ii.gst_rate_percent ORDER BY i.place_of_supply`
    )
    .all(from, to);

  // GSTR-1 HSN summary
  const hsn = db
    .prepare(
      `SELECT ii.hsn_code, ii.gst_rate_percent AS rate, SUM(ii.qty) AS qty,
              SUM(ii.taxable_paise) AS taxable_paise, SUM(ii.igst_paise) AS igst_paise,
              SUM(ii.cgst_paise) AS cgst_paise, SUM(ii.sgst_paise) AS sgst_paise
       ${base} GROUP BY ii.hsn_code, ii.gst_rate_percent ORDER BY ii.hsn_code`
    )
    .all(from, to);

  // GSTR-3B table 3.1(a): outward taxable supplies
  const gstr3b = db
    .prepare(
      `SELECT COALESCE(SUM(ii.taxable_paise), 0) AS taxable_paise,
              COALESCE(SUM(ii.igst_paise), 0) AS igst_paise,
              COALESCE(SUM(ii.cgst_paise), 0) AS cgst_paise,
              COALESCE(SUM(ii.sgst_paise), 0) AS sgst_paise
       ${base}`
    )
    .get(from, to);
   if (req.query.format === 'csv') {
    const section = req.query.section;
    const tax = (r) => [
      rupees(r.taxable_paise), rupees(r.igst_paise), rupees(r.cgst_paise), rupees(r.sgst_paise),
    ];

    if (section === 'b2b') {
      return sendCsv(
        res, `gstr1-b2b_${from}_to_${to}`,
        ['GSTIN', 'Customer', 'Invoice No', 'Invoice date', 'Invoice value',
         'Place of supply', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST'],
        b2b.map((r) => [
          r.gstin, r.customer, r.invoice_no, r.invoice_date, rupees(r.invoice_value_paise),
          r.place_of_supply, r.rate, ...tax(r),
        ])
      );
    }
    if (section === 'b2c') {
      return sendCsv(
        res, `gstr1-b2c_${from}_to_${to}`,
        ['Place of supply', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST'],
        b2c.map((r) => [r.place_of_supply, r.rate, ...tax(r)])
      );
    }
    if (section === 'hsn') {
      return sendCsv(
        res, `gstr1-hsn_${from}_to_${to}`,
        ['HSN', 'Rate %', 'Quantity', 'Taxable', 'IGST', 'CGST', 'SGST'],
        hsn.map((r) => [r.hsn_code, r.rate, r.qty, ...tax(r)])
      );
    }
    if (section === '3b') {
      return sendCsv(
        res, `gstr3b-3.1a_${from}_to_${to}`,
        ['Nature of supply', 'Taxable', 'IGST', 'CGST', 'SGST'],
        [['3.1(a) Outward taxable supplies (other than zero rated, nil rated and exempted)', ...tax(gstr3b)]]
      );
    }
    return res.status(400).json({ error: 'Unknown section' });
  }

  res.json({ from, to, b2b, b2c, hsn, gstr3b });
 
});

module.exports = router;