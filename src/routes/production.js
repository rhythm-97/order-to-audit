
const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const { recordRun, getRunReport } = require('../services/production');
const { addOverhead, getRunCost } = require('../services/costing');

const router = express.Router();

// Production supervisor, admin and owner access
router.use(requireRole('production', 'admin', 'owner'));

const posInt = (n) => Number.isInteger(n) && n > 0;

function handleError(res, error) {
  res.status(400).json({ error: error.message });
}

// List finished products and their current stock
router.get('/products', (req, res) => {
  try {
    const products = db.prepare(`
      SELECT i.id, i.name, i.display_unit, i.unit_factor,
             COALESCE(SUM(l.qty_base), 0) AS stock_base
      FROM items i
      JOIN products p ON p.item_id = i.id
      LEFT JOIN stock_ledger l ON l.item_id = i.id
      GROUP BY i.id
      ORDER BY i.name
    `).all();

    res.json(products.map(p => ({
      ...p,
      stock: p.stock_base / p.unit_factor
    })));
  } catch (e) {
    handleError(res, e);
  }
});

// Record a production run
router.post('/runs', (req, res) => {
  try {
    const {
      productItemId,
      batches = 1,
      actualOutput,
      wastagePouches = 0,
      actualQty = {}
    } = req.body || {};

    if (!posInt(productItemId) || !posInt(batches) ||
        !posInt(actualOutput) ||
        !Number.isInteger(wastagePouches) || wastagePouches < 0 ||
        !actualQty || typeof actualQty !== 'object' || Array.isArray(actualQty)) {
      return res.status(400).json({
        error: 'Invalid production details'
      });
    }

    const runId = recordRun({
      productItemId,
      batches,
      actualOutput,
      wastagePouches,
      actualQty,
      userId: req.session.user.id
    });

    res.status(201).json({
      ok: true,
      runId,
      message: 'Production run recorded successfully',
      report: getRunReport(runId)
    });
  } catch (e) {
    handleError(res, e);
  }
});

// View production run report
router.get('/runs/:id', (req, res) => {
  try {
    const runId = Number(req.params.id);

    if (!posInt(runId)) {
      return res.status(400).json({ error: 'Invalid run ID' });
    }

    const report = getRunReport(runId);

    if (!report.run) {
      return res.status(404).json({ error: 'Production run not found' });
    }

    res.json(report);
  } catch (e) {
    handleError(res, e);
  }
});

// Add labour, electricity, gas or other overhead
router.post('/runs/:id/overheads', (req, res) => {
  try {
    const runId = Number(req.params.id);
    const { kind, amountPaise } = req.body || {};

    if (!posInt(runId) ||
        typeof kind !== 'string' || !kind.trim() ||
        !posInt(amountPaise)) {
      return res.status(400).json({
        error: 'Invalid overhead details'
      });
    }

    const run = db.prepare(
      'SELECT id FROM production_runs WHERE id = ?'
    ).get(runId);

    if (!run) {
      return res.status(404).json({ error: 'Production run not found' });
    }

    addOverhead({
      runId,
      kind: kind.trim(),
      amountPaise,
      userId: req.session.user.id
    });

    res.status(201).json({
      ok: true,
      message: 'Overhead added successfully'
    });
  } catch (e) {
    handleError(res, e);
  }
});

// Calculate production cost
router.get('/runs/:id/cost', (req, res) => {
  try {
    const runId = Number(req.params.id);

    if (!posInt(runId)) {
      return res.status(400).json({ error: 'Invalid run ID' });
    }

    const run = db.prepare(
      'SELECT id FROM production_runs WHERE id = ?'
    ).get(runId);

    if (!run) {
      return res.status(404).json({ error: 'Production run not found' });
    }

    res.json(getRunCost(runId));
  } catch (e) {
    handleError(res, e);
  }
});

module.exports = router;
