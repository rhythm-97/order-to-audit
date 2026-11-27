const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const { qtyText, toCsv } = require('../utils/report');

const router = express.Router();
router.use(requireRole('admin', 'production', 'owner', 'accountant'));

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// Default: indha maadham 1-aam thethi la irundhu inniku varai
function dateRange(req) {
  const d = db.prepare("SELECT date('now','start of month') AS f, date('now') AS t").get();
  return {
    from: isDate(req.query.from) ? req.query.from : d.f,
    to: isDate(req.query.to) ? req.query.to : d.t,
  };
}

// Stock summary: opening + movements = closing
router.get('/summary', (req, res) => {
  const { from, to } = dateRange(req);

  const rows = db
    .prepare(
      `SELECT i.id, i.name, i.type, i.display_unit, i.unit_factor,
        COALESCE(SUM(CASE WHEN l.movement_type = 'opening' OR date(l.created_at) < @fromDate
                          THEN l.qty_base END), 0) AS opening,
        COALESCE(SUM(CASE WHEN l.movement_type = 'purchase'
                          AND date(l.created_at) BETWEEN @fromDate AND @toDate
                          THEN l.qty_base END), 0) AS purchases,
        COALESCE(SUM(CASE WHEN l.movement_type = 'production_output'
                          AND date(l.created_at) BETWEEN @fromDate AND @toDate
                          THEN l.qty_base END), 0) AS produced,
        COALESCE(SUM(CASE WHEN l.movement_type = 'production_issue'
                          AND date(l.created_at) BETWEEN @fromDate AND @toDate
                          THEN l.qty_base END), 0) AS consumed,
        COALESCE(SUM(CASE WHEN l.movement_type IN ('sale', 'sale_return')
                          AND date(l.created_at) BETWEEN @fromDate AND @toDate
                          THEN l.qty_base END), 0) AS sold,
        COALESCE(SUM(CASE WHEN l.movement_type = 'adjustment'
                          AND date(l.created_at) BETWEEN @fromDate AND @toDate
                          THEN l.qty_base END), 0) AS adjustments
       FROM items i LEFT JOIN stock_ledger l ON l.item_id = i.id
       GROUP BY i.id ORDER BY i.type, i.name`
    )
    .all({ fromDate: from, toDate: to });

  res.json({
    from,
    to,
    rows: rows.map((r) => ({
      ...r,
      closing: r.opening + r.purchases + r.produced + r.consumed + r.sold + r.adjustments,
    })),
  });
});

// Stock ledger: oru item-oda ella movements + source document
router.get('/ledger', (req, res) => {
  const item = db
    .prepare('SELECT id, name, display_unit, unit_factor FROM items WHERE id = ?')
    .get(Number(req.query.itemId));
  if (!item) return res.status(404).json({ error: 'Item not found' });

  const { from, to } = dateRange(req);

  const rows = db
    .prepare(
      `SELECT l.id, l.created_at, l.movement_type AS type, l.qty_base, l.ref_table, l.ref_id,
              p.supplier_name, inv.invoice_no, u.name AS user_name
       FROM stock_ledger l
       LEFT JOIN purchases p ON l.ref_table = 'purchases' AND p.id = l.ref_id
       LEFT JOIN invoices inv ON l.ref_table = 'invoices' AND inv.id = l.ref_id
       LEFT JOIN users u ON u.id = l.created_by
       WHERE l.item_id = ? ORDER BY l.id`
    )
    .all(item.id);

  let running = 0; // running balance ella history-yum serthu
  const all = rows.map((r) => {
    running += r.qty_base;
    let source = 'Adjustment';
    if (r.type === 'opening') source = 'Opening stock';
    else if (r.ref_table === 'purchases') source = 'Purchase #' + r.ref_id + ' (' + r.supplier_name + ')';
    else if (r.ref_table === 'production_runs') source = 'Production run #' + r.ref_id;
    else if (r.ref_table === 'invoices') source = (r.type === 'sale_return' ? 'Credit note for ' : 'Invoice ') + r.invoice_no;
    return {
      id: r.id,
      created_at: r.created_at,
      type: r.type,
      qty_base: r.qty_base,
      running_base: running,
      source,
      user: r.user_name || '-',
    };
  });

  const shown = all.filter((r) => {
    const day = r.created_at.slice(0, 10);
    return r.type === 'opening' || (day >= from && day <= to);
  });

   const out = rows.map((r) => ({
    ...r,
    closing: r.opening + r.purchases + r.produced + r.consumed + r.sold + r.adjustments,
  }));

  if (req.query.format === 'csv') {
    const q = (v, r) => qtyText(v, r.unit_factor);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="stock-summary_${from}_to_${to}.csv"`);
    return res.send(
      toCsv(
        ['Item', 'Type', 'Unit', 'Opening', 'Purchases', 'Produced', 'Consumed', 'Sold', 'Adjustments', 'Closing'],
        out.map((r) => [r.name, r.type, r.display_unit, q(r.opening, r), q(r.purchases, r), q(r.produced, r),
          q(r.consumed, r), q(r.sold, r), q(r.adjustments, r), q(r.closing, r)])
      )
    );
  }
  res.json({ from, to, rows: out });
});

module.exports = router;