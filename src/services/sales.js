const db = require('../db/db');
const { getBalance, addMovement } = require('./stock');
const { computeLineTax, financialYear } = require('./gst');

function getOrder(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) throw new Error('Order not found');
  return order;
}

// 1. Salesman order submit. Price price-list-la irundhu varum.
const createOrder = db.transaction(({ customerId, salesmanId, items }) => {
  const orderId = db
    .prepare('INSERT INTO orders (customer_id, salesman_id) VALUES (?,?)')
    .run(customerId, salesmanId).lastInsertRowid;

  for (const it of items) {
    const product = db
      .prepare('SELECT price_paise FROM products WHERE item_id = ?')
      .get(it.productItemId);
    if (!product) throw new Error('Product not found');

    db.prepare(
      'INSERT INTO order_items (order_id, product_item_id, qty, price_paise) VALUES (?,?,?,?)'
    ).run(orderId, it.productItemId, it.qty, product.price_paise);
  }
  return orderId;
});

// 2. Stock cover aagudhaa nu check
function checkStock(orderId) {
  const lines = db
    .prepare(
      `SELECT oi.product_item_id AS itemId, i.name, oi.qty
       FROM order_items oi JOIN items i ON i.id = oi.product_item_id
       WHERE oi.order_id = ?`
    )
    .all(orderId);

  return lines.map((l) => {
    const available = getBalance(l.itemId);
    return {
      itemId: l.itemId,
      name: l.name,
      required: l.qty,
      available,
      shortage: Math.max(0, l.qty - available),
    };
  });
}

// Admin qty / price edit (submitted order-la mattum)
function updateOrderItem({ orderId, orderItemId, qty, pricePaise }) {
  const order = getOrder(orderId);
  if (order.status !== 'submitted') {
    throw new Error(`Order is '${order.status}', cannot edit`);
  }
  const r = db
    .prepare('UPDATE order_items SET qty = ?, price_paise = ? WHERE id = ? AND order_id = ?')
    .run(qty, pricePaise, orderItemId, orderId);
  if (r.changes === 0) throw new Error('Order item not found');
}

function rejectOrder(orderId) {
  const order = getOrder(orderId);
  if (order.status !== 'submitted') {
    throw new Error(`Order is '${order.status}', cannot reject`);
  }
  db.prepare("UPDATE orders SET status = 'rejected' WHERE id = ?").run(orderId);
}
// 3. Admin approve. Stock illana approve aagaadhu, shortage kaattum.
function approveOrder(orderId, adminId) {
  const order = getOrder(orderId);
  if (order.status !== 'submitted') {
    throw new Error(`Order status '${order.status}', cannot approve`);
  }

  const shortages = checkStock(orderId).filter((c) => c.shortage > 0);
  if (shortages.length > 0) return { ok: false, shortages };

  db.prepare("UPDATE orders SET status = 'approved' WHERE id = ?").run(orderId);
  return { ok: true };
}

// 4. GST invoice
const createInvoice = db.transaction((orderId, adminId) => {
  const order = getOrder(orderId);
  if (order.status !== 'approved') throw new Error('Only approved orders can be invoiced');

  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(order.customer_id);
  const today = db.prepare("SELECT date('now') AS d").get().d;

  // Invoice number: INV/2026-27/0001 (financial year-ku oru series)
  const prefix = `INV/${financialYear(today)}/`;
  const count = db
    .prepare('SELECT COUNT(*) AS c FROM invoices WHERE invoice_no LIKE ?')
    .get(prefix + '%').c;
  const invoiceNo = prefix + String(count + 1).padStart(4, '0');

  const lines = db
    .prepare(
      `SELECT oi.product_item_id, oi.qty, oi.price_paise, p.hsn_code, p.gst_rate_percent
       FROM order_items oi JOIN products p ON p.item_id = oi.product_item_id
       WHERE oi.order_id = ?`
    )
    .all(orderId);

  let taxable = 0, cgst = 0, sgst = 0, igst = 0;
  const computed = lines.map((l) => {
    const t = computeLineTax({
      qty: l.qty,
      pricePaise: l.price_paise,
      gstRatePercent: l.gst_rate_percent,
      customerState: customer.state,
    });
    taxable += t.taxable;
    cgst += t.cgst;
    sgst += t.sgst;
    igst += t.igst;
    return { l, t };
  });
  const total = taxable + cgst + sgst + igst;

  const invoiceId = db
    .prepare(
      `INSERT INTO invoices
       (invoice_no, order_id, customer_id, invoice_date, place_of_supply,
        taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(invoiceNo, orderId, customer.id, today, customer.state,
         taxable, cgst, sgst, igst, total, adminId).lastInsertRowid;

  for (const { l, t } of computed) {
    db.prepare(
      `INSERT INTO invoice_items
       (invoice_id, product_item_id, hsn_code, qty, price_paise, taxable_paise,
        gst_rate_percent, cgst_paise, sgst_paise, igst_paise)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(invoiceId, l.product_item_id, l.hsn_code, l.qty, l.price_paise,
          t.taxable, l.gst_rate_percent, t.cgst, t.sgst, t.igst);
  }

  db.prepare("UPDATE orders SET status = 'invoiced' WHERE id = ?").run(orderId);
  return invoiceId;
});

// 5. Dispatch: ippo thaan finished goods stock kuraiyum
const dispatchOrder = db.transaction((orderId, adminId) => {
  const order = getOrder(orderId);
  if (order.status !== 'invoiced') throw new Error('Only invoiced orders can be dispatched');

  const invoice = db
    .prepare("SELECT * FROM invoices WHERE order_id = ? AND status = 'posted'")
    .get(orderId);
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(invoice.id);

  for (const it of items) {
    if (getBalance(it.product_item_id) < it.qty) throw new Error('Not enough stock to dispatch');
  }
  for (const it of items) {
    addMovement({
      itemId: it.product_item_id,
      qty: -it.qty,
      type: 'sale',
      refTable: 'invoices',
      refId: invoice.id,
      userId: adminId,
    });
  }
  db.prepare("UPDATE orders SET status = 'dispatched' WHERE id = ?").run(orderId);
});

// 6. Payment + outstanding
function recordPayment({ invoiceId, amountPaise, mode = 'cash', userId }) {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!inv) throw new Error('Invoice not found');
  if (inv.status !== 'posted') throw new Error('Invoice is cancelled');
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error('Invalid amount');

  const paid = db
    .prepare('SELECT COALESCE(SUM(amount_paise),0) AS s FROM payments WHERE invoice_id = ?')
    .get(invoiceId).s;
  if (amountPaise > inv.total_paise - paid) {
    throw new Error('Payment is more than the amount due');
  }

  db.prepare(
    'INSERT INTO payments (invoice_id, customer_id, amount_paise, mode, created_by) VALUES (?,?,?,?,?)'
  ).run(invoiceId, inv.customer_id, amountPaise, mode, userId);
}

function getOutstanding(customerId) {
  const billed = db
    .prepare("SELECT COALESCE(SUM(total_paise),0) AS s FROM invoices WHERE customer_id = ? AND status = 'posted'")
    .get(customerId).s;
  const paid = db
    .prepare('SELECT COALESCE(SUM(amount_paise),0) AS s FROM payments WHERE customer_id = ?')
    .get(customerId).s;
  return billed - paid;
}

// Invoice cancel = credit note + (dispatch aagi irundha) stock thirumba varum
const cancelInvoice = db.transaction(({ invoiceId, reason, userId }) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!inv) throw new Error('Invoice not found');
  if (inv.status !== 'posted') throw new Error('Invoice is already cancelled');

  const paid = db
    .prepare('SELECT COALESCE(SUM(amount_paise),0) AS s FROM payments WHERE invoice_id = ?')
    .get(invoiceId).s;
  if (paid > 0) throw new Error('Invoice has payments. Refund them before cancelling');

  const today = db.prepare("SELECT date('now') AS d").get().d;
  const prefix = `CN/${financialYear(today)}/`;
  const count = db
    .prepare('SELECT COUNT(*) AS c FROM credit_notes WHERE credit_note_no LIKE ?')
    .get(prefix + '%').c;
  const noteNo = prefix + String(count + 1).padStart(4, '0');

  const creditNoteId = db
    .prepare(
      `INSERT INTO credit_notes
       (credit_note_no, invoice_id, note_date, reason, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    )
    .run(noteNo, invoiceId, today, reason, inv.taxable_paise, inv.cgst_paise,
         inv.sgst_paise, inv.igst_paise, inv.total_paise, userId).lastInsertRowid;

  db.prepare("UPDATE invoices SET status = 'cancelled' WHERE id = ?").run(invoiceId);

  const order = getOrder(inv.order_id);
  if (order.status === 'dispatched') {
    const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(invoiceId);
    for (const it of items) {
      addMovement({
        itemId: it.product_item_id, qty: it.qty, type: 'sale_return',
        refTable: 'invoices', refId: invoiceId, userId,
      });
    }
  }
  db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").run(inv.order_id);
  return { creditNoteId, creditNoteNo: noteNo };
});
module.exports = {
  createOrder, checkStock, approveOrder, rejectOrder, updateOrderItem,
  createInvoice, dispatchOrder, recordPayment, getOutstanding, cancelInvoice,
};