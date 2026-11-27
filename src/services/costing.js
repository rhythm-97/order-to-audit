const db = require('../db/db');
const { logAudit } = require('./audit');

function addOverhead({ runId, kind, amountPaise, userId }) {
  db.prepare(
    'INSERT INTO run_overheads (run_id, kind, amount_paise, created_by) VALUES (?,?,?,?)'
  ).run(runId, kind, amountPaise, userId);
    logAudit({ userId, action: 'overhead_add', entity: 'production_run', entityId: runId, details: { kind, amountPaise } });
}

// Weighted average: run-kku munnaadi vandha receipts (opening + purchases) average.
// rate_paise = display unit-ku (Rs45/kg = 4500), adhanaala unit_factor-aala divide.
function materialCost(itemId, qtyBase, beforeLedgerId, unitFactor) {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(qty_base * rate_paise), 0) AS value,
              COALESCE(SUM(qty_base), 0) AS qty
       FROM stock_ledger
       WHERE item_id = ? AND qty_base > 0 AND rate_paise IS NOT NULL
         AND movement_type IN ('opening', 'purchase') AND id < ?`
    )
    .get(itemId, beforeLedgerId);

  if (r.qty === 0) throw new Error(`No rate for item ${itemId}`);
  return Math.round((qtyBase * r.value) / (r.qty * unitFactor)); // paise
}

function getRunCost(runId) {
  const run = db.prepare('SELECT * FROM production_runs WHERE id = ?').get(runId);

  // Run-oda first issue movement. Idhukku munnaadi vandha purchases mattum count aagum.
  const firstIssueId = db
    .prepare(
      `SELECT MIN(id) AS id FROM stock_ledger
       WHERE ref_table = 'production_runs' AND ref_id = ? AND movement_type = 'production_issue'`
    )
    .get(runId).id;

  const lines = db
    .prepare(
      `SELECT l.item_id, i.name, i.unit_factor, l.actual_qty_base
       FROM production_run_lines l JOIN items i ON i.id = l.item_id
       WHERE l.run_id = ? ORDER BY l.id`
    )
    .all(runId);

  let materials = 0;
  const materialLines = lines.map((l) => {
    const costPaise = materialCost(l.item_id, l.actual_qty_base, firstIssueId, l.unit_factor);
    materials += costPaise;
    return { name: l.name, costPaise };
  });

  const overheadLines = db
    .prepare('SELECT kind, amount_paise FROM run_overheads WHERE run_id = ? ORDER BY id')
    .all(runId);
  const overheads = overheadLines.reduce((sum, o) => sum + o.amount_paise, 0);

  const total = materials + overheads;
  const costPerPacket = Math.round(total / run.actual_output);

  const product = db
    .prepare('SELECT price_paise FROM products WHERE item_id = ?')
    .get(run.product_item_id);
  const marginPaise = product.price_paise - costPerPacket;
  const marginBp = Math.round((marginPaise * 10000) / product.price_paise);

  return {
    materialLines, materials, overheadLines, overheads, total,
    output: run.actual_output,
    costPerPacket,
    sellingPrice: product.price_paise,
    marginPaise, marginBp,
  };
}

module.exports = { addOverhead, getRunCost };