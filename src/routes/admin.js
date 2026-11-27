const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const sales = require('../services/sales');
const { logAudit } = require('../services/audit');

const router = express.Router();
router.use(requireRole('admin'));

const posInt = (n) => Number.isInteger(n) && n > 0;
const uid = (req) => req.session.user.id;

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

  res.json(
    orders.map((o) => {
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
    })
  );
});

router.patch('/orders/:id/items/:itemId', (req, res) => {
  const qty = req.body?.qty;
  const pricePaise = req.body?.pricePaise;
  if (!posInt(qty) || qty > 100000 || !posInt(pricePaise)) {
    return res.status(400).json({ error: 'Invalid quantity or price' });
  }
  const orderId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  run(res, () => {
    const before = db
      .prepare('SELECT qty, price_paise FROM order_items WHERE id = ? AND order_id = ?')
      .get(itemId, orderId);
    sales.updateOrderItem({ orderId, orderItemId: itemId, qty, pricePaise });
    logAudit({ userId: uid(req), action: 'order_item_edit', entity: 'order', entityId: orderId,
      details: { itemId, before, after: { qty, price_paise: pricePaise } } });
    return { ok: true };
  });
});

router.post('/orders/:id/approve', (req, res) =>
  run(res, () => {
    const id = Number(req.params.id);
    const r = sales.approveOrder(id, uid(req));
    if (r.ok) logAudit({ userId: uid(req), action: 'order_approve', entity: 'order', entityId: id });
    return r;
  })
);

router.post('/orders/:id/reject', (req, res) =>
  run(res, () => {
    const id = Number(req.params.id);
    sales.rejectOrder(id);
    logAudit({ userId: uid(req), action: 'order_reject', entity: 'order', entityId: id });
    return { ok: true };
  })
);

router.post('/orders/:id/invoice', (req, res) =>
  run(res, () => {
    const invoiceId = sales.createInvoice(Number(req.params.id), uid(req));
    logAudit({ userId: uid(req), action: 'invoice_create', entity: 'invoice', entityId: invoiceId });
    return { invoiceId };
  })
);

router.post('/orders/:id/dispatch', (req, res) =>
  run(res, () => {
    const id = Number(req.params.id);
    sales.dispatchOrder(id, uid(req));
    logAudit({ userId: uid(req), action: 'order_dispatch', entity: 'order', entityId: id });
    return { ok: true };
  })
);

router.post('/payments', (req, res) => {
  const { invoiceId, amountPaise } = req.body || {};
  if (!posInt(invoiceId) || !posInt(amountPaise)) {
    return res.status(400).json({ error: 'Invalid invoice or amount' });
  }
  run(res, () => {
    sales.recordPayment({ invoiceId, amountPaise, userId: uid(req) });
    logAudit({ userId: uid(req), action: 'payment_record', entity: 'invoice', entityId: invoiceId, details: { amountPaise } });
    return { ok: true };
  });
});

router.post('/invoices/:id/cancel', (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason || reason.length > 200) {
    return res.status(400).json({ error: 'Reason is required (max 200 characters)' });
  }
  run(res, () => {
    const id = Number(req.params.id);
    const r = sales.cancelInvoice({ invoiceId: id, reason, userId: uid(req) });
    logAudit({ userId: uid(req), action: 'invoice_cancel', entity: 'invoice', entityId: id,
      details: { reason, creditNote: r.creditNoteNo } });
    return r;
  });
});

module.exports = router;