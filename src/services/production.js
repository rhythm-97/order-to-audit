const db = require('../db/db');
const { getBalance, addMovement } = require('./stock');
const { logAudit } = require('./audit');

const TOLERANCE_BP = 300; // 3% = 300 basis points

function variance(planned, actual) {
  const bp = Math.round(((actual - planned) * 10000) / planned);
  return { bp, pct: bp / 100, flagged: Math.abs(bp) > TOLERANCE_BP };
}

const recordRun = db.transaction(
  ({ productItemId, batches = 1, actualOutput, wastagePouches = 0, actualQty = {}, userId }) => {
    const bom = db.prepare('SELECT * FROM bom WHERE product_item_id = ?').get(productItemId);
    if (!bom) throw new Error('No BOM for this product');

    const lines = db.prepare('SELECT * FROM bom_lines WHERE bom_id = ?').all(bom.id);
    const expectedOutput = bom.expected_yield * batches;

    for (const l of lines) {
      const actual = actualQty[l.item_id] ?? l.qty_base * batches;
      if (getBalance(l.item_id) < actual) {
               const nm = db.prepare('SELECT name FROM items WHERE id = ?').get(l.item_id).name;
        throw new Error(`Not enough stock: ${nm}`);
      }
    }

    const runId = db
      .prepare(
        `INSERT INTO production_runs
         (product_item_id, bom_id, batches, expected_output, actual_output, wastage_pouches, created_by)
         VALUES (?,?,?,?,?,?,?)`
      )
      .run(productItemId, bom.id, batches, expectedOutput, actualOutput, wastagePouches, userId)
      .lastInsertRowid;

    for (const l of lines) {
      const planned = l.qty_base * batches;
      const actual = actualQty[l.item_id] ?? planned;

      db.prepare(
        'INSERT INTO production_run_lines (run_id, item_id, planned_qty_base, actual_qty_base) VALUES (?,?,?,?)'
      ).run(runId, l.item_id, planned, actual);

      addMovement({
        itemId: l.item_id,
        qty: -actual,
        type: 'production_issue',
        refTable: 'production_runs',
        refId: runId,
        userId,
      });
    }

    addMovement({
      itemId: productItemId,
      qty: actualOutput,
      type: 'production_output',
      refTable: 'production_runs',
      refId: runId,
      userId,
    });
    logAudit({ userId, action: 'production_run_create', entity: 'production_run', entityId: runId, details: { batches, actualOutput, wastagePouches } });
    return runId;
  }
);

function getRunReport(runId) {
  const run = db.prepare('SELECT * FROM production_runs WHERE id = ?').get(runId);
  const lines = db
    .prepare(
      `SELECT i.name, i.display_unit, i.unit_factor,
              l.planned_qty_base AS planned, l.actual_qty_base AS actual
       FROM production_run_lines l JOIN items i ON i.id = l.item_id
       WHERE l.run_id = ?`
    )
    .all(runId);

  return {
    run,
    yield: {
      expected: run.expected_output,
      actual: run.actual_output,
      ...variance(run.expected_output, run.actual_output),
    },
    lines: lines.map((l) => ({ ...l, ...variance(l.planned, l.actual) })),
  };
}

module.exports = { recordRun, getRunReport };