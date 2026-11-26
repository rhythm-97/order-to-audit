const db = require('../db/db');
const { getItemByName, getBalance } = require('../services/stock');
const { recordPurchase } = require('../services/purchase');
const { recordRun, getRunReport } = require('../services/production');
const sales = require('../services/sales');
const { computeLineTax } = require('../services/gst');
const costing = require('../services/costing');

const rupees = (paise) => (paise / 100).toFixed(2); // display-kku mattum
const uid = (username) =>
  db.prepare('SELECT id FROM users WHERE username = ?').get(username).id;
const custByName = (name) => db.prepare('SELECT * FROM customers WHERE name = ?').get(name);

const flour = getItemByName('Flour');
const oil = getItemByName('Cooking oil');
const spice = getItemByName('Salt and spice mix');
const pouch = getItemByName('200 g pouch');
const carton = getItemByName('Carton (20 packets)');
const murukku = getItemByName('Murukku 200 g');

// ---------- PRODUCTION LOOP (section 5, step 1 to 3) ----------
const production = uid('production');

recordPurchase({
  supplier: 'Flour Supplier',
  userId: production,
  lines: [{ itemId: flour.id, qty: 60000, ratePaise: 4500 }],
});

const runId = recordRun({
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

console.log('--- Closing balances ---');
for (const it of [flour, oil, spice, pouch, carton, murukku]) {
  console.log(`${it.name}: ${getBalance(it.id) / it.unit_factor} ${it.display_unit}`);
}

const r = getRunReport(runId);
console.log('\n--- Variance report ---');
console.log(
  `Yield: ${r.yield.actual} vs ${r.yield.expected} expected, ${r.yield.pct}% ${r.yield.flagged ? 'FLAGGED' : 'ok'}`
);
for (const l of r.lines) {
  console.log(
    `${l.name}: planned ${l.planned / l.unit_factor}, actual ${l.actual / l.unit_factor}, ${l.pct}% ${l.flagged ? 'FLAGGED' : 'ok'}`
  );
}

// ---------- SALES LOOP (section 5, step 4 to 7) ----------
const salesmanA = uid('salesman_a');
const salesmanB = uid('salesman_b');
const admin = uid('admin');
const retailerA = custByName('Retailer A');
const distB = custByName('Distributor B');

console.log('\n--- Sales: Retailer A (150 packets) ---');
const orderA = sales.createOrder({
  customerId: retailerA.id,
  salesmanId: salesmanA,
  items: [{ productItemId: murukku.id, qty: 150 }],
});
console.log('Approved?', sales.approveOrder(orderA, admin).ok);

const invA = sales.createInvoice(orderA, admin);
sales.dispatchOrder(orderA, admin);
const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invA);
console.log(
  `Invoice ${inv.invoice_no}: taxable ${rupees(inv.taxable_paise)} + CGST ${rupees(inv.cgst_paise)} + SGST ${rupees(inv.sgst_paise)} + IGST ${rupees(inv.igst_paise)} = ${rupees(inv.total_paise)}`
);
console.log(`Finished goods now: ${getBalance(murukku.id)} packets`);

console.log('\n--- Sales: Distributor B (120 packets) ---');
const orderB = sales.createOrder({
  customerId: distB.id,
  salesmanId: salesmanB,
  items: [{ productItemId: murukku.id, qty: 120 }],
});
const approvalB = sales.approveOrder(orderB, admin);
console.log('Approved?', approvalB.ok);
(approvalB.shortages || []).forEach((s) =>
  console.log(
    `  SHORTAGE: ${s.name} needed ${s.required}, available ${s.available}, short by ${s.shortage}`
  )
);
const preview = computeLineTax({
  qty: 120,
  pricePaise: 5000,
  gstRatePercent: 5,
  customerState: distB.state,
});
console.log(
  `If invoiced: taxable ${rupees(preview.taxable)} + IGST ${rupees(preview.igst)} = ${rupees(preview.total)}`
);

console.log('\n--- Payment ---');
sales.recordPayment({ invoiceId: invA, amountPaise: 400000, userId: admin });
console.log(`Retailer A outstanding: Rs ${rupees(sales.getOutstanding(retailerA.id))}`);

costing.addOverhead({ runId, kind: 'labour', amountPaise: 120000, userId: production });
costing.addOverhead({ runId, kind: 'gas/power', amountPaise: 60000, userId: production });

const c = costing.getRunCost(runId);
console.log('\n--- Costing (weighted average) ---');
c.materialLines.forEach((m) => console.log(`  ${m.name}: Rs ${rupees(m.costPaise)}`));
console.log(`Materials: Rs ${rupees(c.materials)}`);
c.overheadLines.forEach((o) => console.log(`  ${o.kind}: Rs ${rupees(o.amount_paise)}`));
console.log(`Total run cost: Rs ${rupees(c.total)} for ${c.output} packets`);
console.log(`Cost per packet: Rs ${rupees(c.costPerPacket)}`);
console.log(
  `Selling price: Rs ${rupees(c.sellingPrice)}, margin Rs ${rupees(c.marginPaise)} (${c.marginBp / 100}%)`
);