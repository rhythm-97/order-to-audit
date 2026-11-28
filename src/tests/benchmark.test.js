process.env.DB_FILE = ':memory:'; // real factory.db-a thodaadhu

const test = require('node:test');
const assert = require('node:assert/strict');

require('../db/seed'); // memory DB-la seed data
const db = require('../db/db');
const { getItemByName: item, getBalance } = require('../services/stock');
const { recordPurchase } = require('../services/purchase');
const { recordRun, getRunReport } = require('../services/production');
const sales = require('../services/sales');
const costing = require('../services/costing');

const uid = (u) => db.prepare('SELECT id FROM users WHERE username = ?').get(u).id;
const cust = (n) => db.prepare('SELECT * FROM customers WHERE name = ?').get(n);

const flour = item('Flour');
const oil = item('Cooking oil');
const spice = item('Salt and spice mix');
const pouch = item('200 g pouch');
const carton = item('Carton (20 packets)');
const murukku = item('Murukku 200 g');
const production = uid('production');
const admin = uid('admin');
const retailerA = cust('Retailer A');
const distB = cust('Distributor B');

let runId;
let invA;

test('production loop: balances, variance, flags', () => {
  recordPurchase({
    supplier: 'Flour Supplier',
    userId: production,
    lines: [{ itemId: flour.id, qty: 60000, ratePaise: 4500 }],
  });
  runId = recordRun({
    productItemId: murukku.id,
    batches: 1,
    actualOutput: 188,
    wastagePouches: 6,
    userId: production,
    actualQty: {
      [flour.id]: 40000,
      [oil.id]: 10500,
      [spice.id]: 1200,
      [pouch.id]: 194,
      [carton.id]: 9,
    },
  });

  assert.equal(getBalance(flour.id), 120000);
  assert.equal(getBalance(oil.id), 19500);
  assert.equal(getBalance(pouch.id), 306);
  assert.equal(getBalance(murukku.id), 238);

  const rep = getRunReport(runId);
  assert.equal(rep.yield.bp, -600);
  assert.equal(rep.yield.flagged, true);
  const oilLine = rep.lines.find((l) => l.name === 'Cooking oil');
  assert.equal(oilLine.bp, 500);
  assert.equal(oilLine.flagged, true);
});

test('sales loop: invoice, dispatch, shortage, payment', () => {
  const orderA = sales.createOrder({
    customerId: retailerA.id,
    salesmanId: uid('salesman_a'),
    items: [{ productItemId: murukku.id, qty: 150 }],
  });
  assert.equal(sales.approveOrder(orderA, admin).ok, true);
  invA = sales.createInvoice(orderA, admin);
  sales.dispatchOrder(orderA, admin);

  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invA);
  assert.match(inv.invoice_no, /^INV\/\d{4}-\d{2}\/0001$/);
  assert.equal(inv.taxable_paise, 750000);
  assert.equal(inv.cgst_paise, 18750);
  assert.equal(inv.sgst_paise, 18750);
  assert.equal(inv.igst_paise, 0);
  assert.equal(inv.total_paise, 787500);
  assert.equal(getBalance(murukku.id), 88);

  const orderB = sales.createOrder({
    customerId: distB.id,
    salesmanId: uid('salesman_b'),
    items: [{ productItemId: murukku.id, qty: 120 }],
  });
  const r = sales.approveOrder(orderB, admin);
  assert.equal(r.ok, false);
  assert.equal(r.shortages[0].shortage, 32);

  sales.recordPayment({ invoiceId: invA, amountPaise: 400000, userId: admin });
  assert.equal(sales.getOutstanding(retailerA.id), 387500);
  assert.throws(
    () => sales.recordPayment({ invoiceId: invA, amountPaise: 999999999, userId: admin }),
    /more than the amount due/
  );
});

test('costing: weighted average, cost per packet', () => {
  costing.addOverhead({ runId, kind: 'labour', amountPaise: 120000, userId: production });
  costing.addOverhead({ runId, kind: 'gas/power', amountPaise: 60000, userId: production });
  const c = costing.getRunCost(runId);
  assert.equal(c.materials, 405500);
  assert.equal(c.total, 585500);
  assert.equal(c.costPerPacket, 3114);
});

test('invoice cancel: credit note, stock returns, no double cancel', () => {
  const order = sales.createOrder({
    customerId: retailerA.id,
    salesmanId: uid('salesman_a'),
    items: [{ productItemId: murukku.id, qty: 10 }],
  });
  sales.approveOrder(order, admin);
  const inv = sales.createInvoice(order, admin);
  sales.dispatchOrder(order, admin);
  assert.equal(getBalance(murukku.id), 78);

  const cn = sales.cancelInvoice({ invoiceId: inv, reason: 'test', userId: admin });
  assert.match(cn.creditNoteNo, /^CN\//);
  assert.equal(getBalance(murukku.id), 88);
  assert.equal(db.prepare('SELECT status FROM invoices WHERE id = ?').get(inv).status, 'cancelled');
  assert.throws(
    () => sales.cancelInvoice({ invoiceId: inv, reason: 'again', userId: admin }),
    /already cancelled/
  );
});