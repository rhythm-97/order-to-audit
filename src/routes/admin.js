const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const sales = require('../services/sales');

const router = express.Router();
router.use(requireRole('admin')); // indha file-la ella route-um admin-ku mattum

const posInt = (n) => Number.isInteger(n) && n > 0;

function run(res, fn) {
  try {
    res.json(fn());
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}

router.get('/orders', (req, res) => {
  const orders = db
    .prepare(
      `SELECT o.id, o.status, o.created_at, c.name AS customer, u.name AS salesman
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       JOIN users u ON u.id = o.salesman_id
       ORDER BY o.id DESC`
    )
    .all();

  const result = orders.map((o) => {
    const items = db
      .prepare(
        `SELECT oi.id, i.name, oi.qty, oi.price_paise
         FROM order_items oi JOIN items i ON i.id = oi.product_item_id
         WHERE oi.order_id = ?`
      )
      .all(o.id);
    const total = items.reduce((s, it) => s + it.qty * it.price_paise, 0);

    const invoice =
      db
        .prepare(
          `SELECT i.id, i.invoice_no, i.total_paise,
                  COALESCE((SELECT SUM(amount_paise) FROM payments WHERE invoice_id = i.id), 0) AS paid_paise
           FROM invoices i WHERE i.order_id = ? AND i.status = 'posted'`
        )
        .get(o.id) || null;

    const stock = o.status === 'submitted' ? sales.checkStock(o.id) : [];
    return { ...o, total_paise: total, items, stock, invoice };
  });

  res.json(result);
});

router.patch('/orders/:id/items/:itemId', (req, res) => {
  const qty = req.body?.qty;
  const pricePaise = req.body?.pricePaise;
  if (!posInt(qty) || qty > 100000 || !posInt(pricePaise)) {
    return res.status(400).json({ error: 'Invalid quantity or price' });
  }
  run(res, () => {
    sales.updateOrderItem({
      orderId: Number(req.params.id),
      orderItemId: Number(req.params.itemId),
      qty,
      pricePaise,
    });
    return { ok: true };
  });
});

router.post('/orders/:id/approve', (req, res) =>
  run(res, () => sales.approveOrder(Number(req.params.id), req.session.user.id))
);

router.post('/orders/:id/reject', (req, res) =>
  run(res, () => {
    sales.rejectOrder(Number(req.params.id));
    return { ok: true };
  })
);

router.post('/orders/:id/invoice', (req, res) =>
  run(res, () => ({ invoiceId: sales.createInvoice(Number(req.params.id), req.session.user.id) }))
);

router.post('/orders/:id/dispatch', (req, res) =>
  run(res, () => {
    sales.dispatchOrder(Number(req.params.id), req.session.user.id);
    return { ok: true };
  })
);

router.post('/payments', (req, res) => {
  const { invoiceId, amountPaise } = req.body || {};
  if (!posInt(invoiceId) || !posInt(amountPaise)) {
    return res.status(400).json({ error: 'Invalid invoice or amount' });
  }
  run(res, () => {
    sales.recordPayment({ invoiceId, amountPaise, userId: req.session.user.id });
    return { ok: true };
  });
});

module.exports = router;