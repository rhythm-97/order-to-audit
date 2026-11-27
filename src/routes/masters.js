const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireRole('admin', 'production', 'owner', 'accountant'));

router.get('/', (req, res) => {
  const items = db
    .prepare(
      `SELECT i.name, i.type, i.display_unit, p.price_paise, p.hsn_code, p.gst_rate_percent
       FROM items i LEFT JOIN products p ON p.item_id = i.id ORDER BY i.type, i.name`
    )
    .all();
  const customers = db.prepare('SELECT name, type, gstin, state FROM customers ORDER BY name').all();
  const bom = db
    .prepare(
      `SELECT pi.name AS product, b.expected_yield, ri.name AS item, ri.display_unit, ri.unit_factor, bl.qty_base
       FROM bom b JOIN items pi ON pi.id = b.product_item_id
       JOIN bom_lines bl ON bl.bom_id = b.id JOIN items ri ON ri.id = bl.item_id
       ORDER BY b.id, bl.id`
    )
    .all();
  res.json({ items, customers, bom });
});

module.exports = router;