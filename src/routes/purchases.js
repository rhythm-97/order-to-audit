
const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const { recordPurchase } = require('../services/purchase');

const router = express.Router();

// Admin and owner can record purchases
router.use(requireRole('admin', 'owner'));

const posInt = (n) => Number.isInteger(n) && n > 0;

router.get('/', (req, res) => {
  try {
    const purchases = db.prepare(`
      SELECT id, supplier_name, purchase_date, created_at
      FROM purchases
      ORDER BY id DESC
    `).all();

    res.json(purchases);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/', (req, res) => {
  try {
    const { supplier, lines } = req.body || {};

    if (typeof supplier !== 'string' || !supplier.trim()) {
      return res.status(400).json({ error: 'Supplier name is required' });
    }

    if (!Array.isArray(lines) || lines.length === 0) {
      return res.status(400).json({ error: 'Add at least one purchase item' });
    }

    for (const line of lines) {
      if (
        !posInt(line.itemId) ||
        !posInt(line.qty) ||
        !posInt(line.ratePaise)
      ) {
        return res.status(400).json({
          error: 'Invalid item, quantity or purchase rate'
        });
      }

      const item = db.prepare(
        'SELECT id, type FROM items WHERE id = ?'
      ).get(line.itemId);

      if (!item || !['raw', 'packaging'].includes(item.type)) {
        return res.status(400).json({
          error: `Invalid raw material or packaging item: ${line.itemId}`
        });
      }
    }

    const purchaseId = recordPurchase({
      supplier: supplier.trim(),
      lines,
      userId: req.session.user.id
    });

    res.status(201).json({
      ok: true,
      purchaseId,
      message: 'Purchase recorded successfully'
    });

  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
