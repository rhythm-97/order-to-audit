const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const { getBalance } = require('../services/stock');
const { getRunReport } = require('../services/production');
const { getRunCost } = require('../services/costing');

const router = express.Router();
router.use(requireRole('owner', 'admin', 'accountant'));

router.get('/', (req, res) => {
  const ordersToday = db
    .prepare("SELECT status, COUNT(*) AS n FROM orders WHERE date(created_at) = date('now') GROUP BY status")
    .all();
  const salesToday = db
    .prepare(
      `SELECT COALESCE(SUM(taxable_paise),0) AS taxable_paise, COALESCE(SUM(total_paise),0) AS total_paise
       FROM invoices WHERE status = 'posted' AND invoice_date = date('now')`
    )
    .get();

  const stock = db
    .prepare('SELECT id, name, type, display_unit, unit_factor FROM items ORDER BY type, name')
    .all()
    .map((i) => ({ name: i.name, type: i.type, unit: i.display_unit, factor: i.unit_factor, balance_base: getBalance(i.id) }));

  const alerts = [];
  let latestCost = null;
  db.prepare('SELECT id FROM production_runs ORDER BY id DESC LIMIT 5').all().forEach((r, idx) => {
    const rep = getRunReport(r.id);
    if (rep.yield.flagged) alerts.push({ run: r.id, what: 'Yield', pct: rep.yield.pct });
    rep.lines.filter((l) => l.flagged).forEach((l) => alerts.push({ run: r.id, what: l.name, pct: l.pct }));
    if (idx === 0) {
      const c = getRunCost(r.id);
      const product = db.prepare('SELECT name FROM items WHERE id = ?').get(rep.run.product_item_id).name;
      latestCost = { run: r.id, product, cost_paise: c.costPerPacket, price_paise: c.sellingPrice, margin_bp: c.marginBp };
    }
  });

  const dues = db
    .prepare(
      `SELECT c.name AS customer,
              SUM(i.total_paise) - COALESCE((SELECT SUM(p.amount_paise) FROM payments p
                JOIN invoices i2 ON i2.id = p.invoice_id
                WHERE p.customer_id = c.id AND i2.status = 'posted'), 0) AS due_paise
       FROM customers c JOIN invoices i ON i.customer_id = c.id AND i.status = 'posted'
       GROUP BY c.id`
    )
    .all()
    .filter((d) => d.due_paise > 0)
    .sort((a, b) => b.due_paise - a.due_paise);

  const salesByDay = db
    .prepare(
      `SELECT invoice_date AS day, SUM(taxable_paise) AS taxable_paise
       FROM invoices WHERE status = 'posted' AND invoice_date >= date('now', '-6 days')
       GROUP BY invoice_date ORDER BY invoice_date`
    )
    .all();
  const ordersByStatus = db
    .prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status ORDER BY n DESC')
    .all();

  res.json({
    ordersToday, salesToday, stock, alerts, latestCost, salesByDay, ordersByStatus,
    outstanding_paise: dues.reduce((s, d) => s + d.due_paise, 0),
    topDues: dues.slice(0, 5),
  });
});

module.exports = router;