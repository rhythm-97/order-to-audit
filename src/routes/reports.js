const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const { rupees, qtyText, toCsv } = require('../utils/report');
const { getRunReport } = require('../services/production');
const { getRunCost } = require('../services/costing');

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
// ---------- Purchase register ----------
router.get('/purchase-register', (req, res) => {
  const { from, to } = dateRange(req.query);

  const rows = db
    .prepare(
      `SELECT p.id AS purchase_id, p.purchase_date, p.supplier_name,
              i.name AS item, i.display_unit, i.unit_factor,
              pl.qty_base, pl.rate_paise
       FROM purchase_lines pl
       JOIN purchases p ON p.id = pl.purchase_id
       JOIN items i ON i.id = pl.item_id
       WHERE p.purchase_date BETWEEN ? AND ?
       ORDER BY p.purchase_date, p.id, pl.id`
    )
    .all(from, to)
    .map((r) => ({
      purchase_id: r.purchase_id,
      purchase_date: r.purchase_date,
      supplier: r.supplier_name,
      item: r.item,
      unit: r.display_unit,
      qty: qtyText(r.qty_base, r.unit_factor),
      rate_paise: r.rate_paise, // display unit-ku (Rs per kg)
      amount_paise: Math.round((r.qty_base * r.rate_paise) / r.unit_factor),
    }));

  const total_paise = rows.reduce((s, r) => s + r.amount_paise, 0);

  if (req.query.format === 'csv') {
    return sendCsv(
      res,
      `purchase-register_${from}_to_${to}`,
      ['Purchase No', 'Date', 'Supplier', 'Item', 'Unit', 'Quantity', 'Rate (Rs per unit)', 'Amount'],
      [
        ...rows.map((r) => [
          r.purchase_id, r.purchase_date, r.supplier, r.item, r.unit, r.qty,
          rupees(r.rate_paise), rupees(r.amount_paise),
        ]),
        ['TOTAL', '', '', '', '', '', '', rupees(total_paise)],
      ]
    );
  }

  res.json({ from, to, rows, total_paise });
});

// ---------- Outstanding + ageing ----------
router.get('/outstanding', (req, res) => {
   const today = db.prepare("SELECT date('now') AS d").get().d;
  const asOf = isDate(req.query.asOf) ? req.query.asOf : isDate(req.query.to) ? req.query.to : today;

  // Posted invoices + andha thethi varaikkum vandha payments
  const invoices = db
    .prepare(
      `SELECT i.id, i.customer_id, c.name AS customer, i.total_paise,
              COALESCE((SELECT SUM(p.amount_paise) FROM payments p
                        WHERE p.invoice_id = i.id AND p.payment_date <= @asOf), 0) AS paid_paise,
              CAST(julianday(@asOf) - julianday(i.invoice_date) AS INTEGER) AS age_days
       FROM invoices i JOIN customers c ON c.id = i.customer_id
       WHERE i.status = 'posted' AND i.invoice_date <= @asOf
       ORDER BY c.name, i.invoice_date, i.id`
    )
    .all({ asOf });

  const byCustomer = new Map();
  for (const inv of invoices) {
    const due = inv.total_paise - inv.paid_paise;
    if (due <= 0) continue; // full-ah paid aana invoice list-la varaadhu

    let c = byCustomer.get(inv.customer_id);
    if (!c) {
      c = { customer: inv.customer, open_invoices: 0, due_paise: 0, b0_30: 0, b31_60: 0, b61_90: 0, b90p: 0 };
      byCustomer.set(inv.customer_id, c);
    }
    c.open_invoices += 1;
    c.due_paise += due;

    const bucket =
      inv.age_days <= 30 ? 'b0_30' : inv.age_days <= 60 ? 'b31_60' : inv.age_days <= 90 ? 'b61_90' : 'b90p';
    c[bucket] += due;
  }

  const rows = [...byCustomer.values()];
  const totals = { open_invoices: 0, due_paise: 0, b0_30: 0, b31_60: 0, b61_90: 0, b90p: 0 };
  rows.forEach((r) => {
    for (const k of Object.keys(totals)) totals[k] += r[k];
  });

  // CSV block eppavum res.json-kku MUNNAADI irukkanum
  if (req.query.format === 'csv') {
    return sendCsv(
      res,
      `outstanding_as-of_${asOf}`,
      ['Customer', 'Open invoices', 'Total due', '0-30 days', '31-60 days', '61-90 days', '90+ days'],
      [
        ...rows.map((r) => [
          r.customer, r.open_invoices, rupees(r.due_paise), rupees(r.b0_30),
          rupees(r.b31_60), rupees(r.b61_90), rupees(r.b90p),
        ]),
        [
          'TOTAL', totals.open_invoices, rupees(totals.due_paise), rupees(totals.b0_30),
          rupees(totals.b31_60), rupees(totals.b61_90), rupees(totals.b90p),
        ],
      ]
    );
  }

    res.json({ from: asOf, to: asOf, asOf, rows, totals });
});

// ---------- Production: planned vs actual ----------
router.get('/production', (req, res) => {
  const { from, to } = dateRange(req.query);
  const runs = db
    .prepare(
      `SELECT r.id, date(r.created_at) AS d, i.name AS product
       FROM production_runs r JOIN items i ON i.id = r.product_item_id
       WHERE date(r.created_at) BETWEEN ? AND ? ORDER BY r.id`
    )
    .all(from, to);

  const rows = [];
  for (const r of runs) {
    const rep = getRunReport(r.id);
    const y = rep.yield;
    const base = { run: r.id, date: r.d, product: r.product };
    rows.push({ ...base, item: 'Output', unit: 'packets', planned: String(y.expected), actual: String(y.actual), pct: y.pct, flagged: y.flagged, cost_paise: getRunCost(r.id).costPerPacket });
    rows.push({ ...base, item: 'Wastage: damaged pouches', unit: 'pcs', planned: '', actual: String(rep.run.wastage_pouches), pct: '', flagged: false, cost_paise: null });
    for (const l of rep.lines) {
      rows.push({ ...base, item: l.name, unit: l.display_unit, planned: qtyText(l.planned, l.unit_factor), actual: qtyText(l.actual, l.unit_factor), pct: l.pct, flagged: l.flagged, cost_paise: null });
    }
  }

  if (req.query.format === 'csv') {
    return sendCsv(
      res, `production_${from}_to_${to}`,
      ['Run', 'Date', 'Product', 'Item', 'Unit', 'Planned', 'Actual', 'Variance %', 'Flag', 'Cost per packet'],
      rows.map((r) => [r.run, r.date, r.product, r.item, r.unit, r.planned, r.actual, r.pct,
        r.flagged ? 'FLAGGED' : '', r.cost_paise === null ? '' : rupees(r.cost_paise)])
    );
  }
  res.json({ from, to, rows });
});

// ---------- Payments / collections ----------
router.get('/payments', (req, res) => {
  const { from, to } = dateRange(req.query);
  const rows = db
    .prepare(
      `SELECT p.id, p.payment_date, c.name AS customer, i.invoice_no, p.amount_paise, p.mode
       FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN customers c ON c.id = p.customer_id
       WHERE p.payment_date BETWEEN ? AND ? ORDER BY p.payment_date, p.id`
    )
    .all(from, to);
  const total_paise = rows.reduce((s, r) => s + r.amount_paise, 0);

  if (req.query.format === 'csv') {
    return sendCsv(
      res, `payments_${from}_to_${to}`,
      ['Receipt No', 'Date', 'Customer', 'Invoice', 'Mode', 'Amount'],
      [...rows.map((r) => [r.id, r.payment_date, r.customer, r.invoice_no, r.mode, rupees(r.amount_paise)]),
       ['TOTAL', '', '', '', '', rupees(total_paise)]]
    );
  }
  res.json({ from, to, rows, total_paise });
});
router.get('/audit-log', (req, res) => {
  const { from, to } = dateRange(req.query);
  const rows = db
    .prepare(
      `SELECT a.id, a.created_at, COALESCE(u.name, '-') AS user, a.action, a.entity, a.entity_id, a.details
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
       WHERE date(a.created_at) BETWEEN ? AND ? ORDER BY a.id DESC`
    )
    .all(from, to);
  if (req.query.format === 'csv') {
    return sendCsv(res, `audit-log_${from}_to_${to}`,
      ['Time', 'User', 'Action', 'Entity', 'Entity id', 'Details'],
      rows.map((r) => [r.created_at, r.user, r.action, r.entity, r.entity_id, r.details]));
  }
  res.json({ from, to, rows });
});
module.exports = router;