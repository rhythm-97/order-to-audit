const express = require('express');
const db = require('../db/db');
const { requireRole } = require('../middleware/auth');
const sales = require('../services/sales');

const router = express.Router();

// Order screen-ku customer list
router.get('/customers', requireRole('salesman', 'admin'), (req, res) => {
  res.json(db.prepare('SELECT id, name, type, state FROM customers ORDER BY name').all());
});

// Product list + price
router.get('/products', requireRole('salesman', 'admin'), (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT p.item_id AS id, i.name, p.price_paise
         FROM products p JOIN items i ON i.id = p.item_id ORDER BY i.name`
      )
      .all()
  );
});

// Salesman order submit
router.post('/orders', requireRole('salesman'), (req, res) => {
  const { customerId, items } = req.body || {};
  const validInt = (n) => Number.isInteger(n) && n > 0;

  if (!validInt(customerId) || !Array.isArray(items) || items.length === 0 || items.length > 50) {
    return res.status(400).json({ error: 'Customer and items are required' });
  }
  for (const it of items) {
    if (!validInt(it.productItemId) || !validInt(it.qty) || it.qty > 100000) {
      return res.status(400).json({ error: 'Invalid item or quantity' });
    }
  }
  if (!db.prepare('SELECT id FROM customers WHERE id = ?').get(customerId)) {
    return res.status(400).json({ error: 'Customer not found' });
  }

  try {
    // salesmanId session-la irundhu, price DB-la irundhu. Client-kitta nambala.
    const orderId = sales.createOrder({
      customerId,
      salesmanId: req.session.user.id,
      items,
    });
    res.status(201).json({ orderId });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Salesman-oda own orders mattum
router.get('/my-orders', requireRole('salesman'), (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT o.id, o.status, o.created_at, c.name AS customer,
                COALESCE(SUM(oi.qty * oi.price_paise), 0) AS total_paise
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         LEFT JOIN order_items oi ON oi.order_id = o.id
         WHERE o.salesman_id = ?
         GROUP BY o.id ORDER BY o.id DESC`
      )
      .all(req.session.user.id)
  );
});

// Customer-wise sales (invoice aana orders)
router.get('/my-sales', requireRole('salesman'), (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT c.name AS customer, COUNT(i.id) AS invoices,
                COALESCE(SUM(i.taxable_paise), 0) AS taxable_paise
         FROM invoices i
         JOIN orders o ON o.id = i.order_id
         JOIN customers c ON c.id = i.customer_id
         WHERE o.salesman_id = ? AND i.status = 'posted'
         GROUP BY c.id ORDER BY taxable_paise DESC`
      )
      .all(req.session.user.id)
  );
});

module.exports = router;