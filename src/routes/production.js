const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const { getBalance } = require('../services/stock');
const { recordPurchase } = require('../services/purchase');
const { recordRun, getRunReport } = require('../services/production');
const { addOverhead, getRunCost } = require('../services/costing');
const { parseDecimal } = require('../utils/units');

const router = express.Router();
const canView = requireRole('production', 'admin', 'owner', 'accountant');
const canWrite = requireRole('production');

const posInt = (n) => Number.isInteger(n) && n > 0;
const bad = (res, msg) => res.status(400).json({ error: msg });

function run(res, fn, status = 200) {
  try {
    res.status(status).json(fn());
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}

// Stock balances (ledger-la irundhu)
router.get('/items', canView, (req, res) => {
  const items = db
    .prepare('SELECT id, name, type, display_unit, unit_factor FROM items ORDER BY type, name')
    .all();
  res.json(items.map((i) => ({ ...i, balance_base: getBalance(i.id) })));
});

// BOM irukkura products
router.get('/products', canView, (req, res) => {
  res.json(
    db
      .prepare('SELECT i.id, i.name FROM items i JOIN bom b ON b.product_item_id = i.id ORDER BY i.name')
      .all()
  );
});

router.get('/bom/:productId', canView, (req, res) => {
  const bom = db
    .prepare('SELECT * FROM bom WHERE product_item_id = ?')
    .get(Number(req.params.productId));
  if (!bom) return res.status(404).json({ error: 'No BOM for this product' });

  const lines = db
    .prepare(
      `SELECT bl.item_id AS itemId, i.name, i.display_unit, i.unit_factor, bl.qty_base
       FROM bom_lines bl JOIN items i ON i.id = bl.item_id
       WHERE bl.bom_id = ? ORDER BY bl.id`
    )
    .all(bom.id);
  res.json({ expectedYield: bom.expected_yield, lines });
});

// Purchase: raw / packaging receipt
router.post('/purchases', canWrite, (req, res) => {
  const { supplier, lines } = req.body || {};
  if (typeof supplier !== 'string' || !supplier.trim() || supplier.length > 100) {
    return bad(res, 'Supplier name is required');
  }
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 50) {
    return bad(res, 'At least one line is required');
  }

  const parsed = [];
  for (const l of lines) {
    const item = db
      .prepare("SELECT * FROM items WHERE id = ? AND type IN ('raw','packaging')")
      .get(l?.itemId);
    const qty = item ? parseDecimal(l.qty, item.unit_factor) : null;
    const ratePaise = parseDecimal(l?.rate, 100);
    if (!item || !qty || !ratePaise) return bad(res, 'Invalid item, quantity or rate');
    parsed.push({ itemId: item.id, qty, ratePaise });
  }

  run(
    res,
    () => ({
      purchaseId: recordPurchase({
        supplier: supplier.trim(),
        lines: parsed,
        userId: req.session.user.id,
      }),
    }),
    201
  );
});

// Production run
router.post('/runs', canWrite, (req, res) => {
  const b = req.body || {};
  const wastage = b.wastagePouches ?? 0;

  if (
    !posInt(b.productItemId) ||
    !posInt(b.batches) || b.batches > 100 ||
    !posInt(b.actualOutput) || b.actualOutput > 1000000 ||
    !Number.isInteger(wastage) || wastage < 0 ||
    !Array.isArray(b.lines)
  ) {
    return bad(res, 'Invalid batches, output or wastage');
  }

  const actualQty = {};
  for (const l of b.lines) {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(l?.itemId);
    const qty = item ? parseDecimal(l.qty, item.unit_factor) : null;
    if (!item || qty === null) return bad(res, 'Invalid quantity in one of the lines');
    actualQty[item.id] = qty;
  }

  run(
    res,
    () => ({
      runId: recordRun({
        productItemId: b.productItemId,
        batches: b.batches,
        actualOutput: b.actualOutput,
        wastagePouches: wastage,
        actualQty,
        userId: req.session.user.id,
      }),
    }),
    201
  );
});

// Labour / gas / power
router.post('/runs/:id/overheads', canWrite, (req, res) => {
  const { kind, amount } = req.body || {};
  const amountPaise = parseDecimal(amount, 100);
  const runId = Number(req.params.id);

  if (!['labour', 'gas/power', 'other'].includes(kind) || !amountPaise) {
    return bad(res, 'Invalid overhead type or amount');
  }
  if (!db.prepare('SELECT id FROM production_runs WHERE id = ?').get(runId)) {
    return res.status(404).json({ error: 'Run not found' });
  }

  run(
    res,
    () => {
      addOverhead({ runId, kind, amountPaise, userId: req.session.user.id });
      return { ok: true };
    },
    201
  );
});

// Runs list: variance + cost
router.get('/runs', canView, (req, res) => {
  const runs = db
    .prepare(
      `SELECT r.id, r.created_at, i.name AS product
       FROM production_runs r JOIN items i ON i.id = r.product_item_id
       ORDER BY r.id DESC`
    )
    .all();
  res.json(runs.map((r) => ({ ...r, report: getRunReport(r.id), cost: getRunCost(r.id) })));
});

module.exports = router;