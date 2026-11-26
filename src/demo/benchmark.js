const db = require('../db/db');
const { getItemByName, getBalance } = require('../services/stock');
const { recordPurchase } = require('../services/purchase');
const { recordRun, getRunReport } = require('../services/production');

const userId = db.prepare("SELECT id FROM users WHERE username = 'production'").get().id;
const item = (name) => getItemByName(name);

const flour = item('Flour');
const oil = item('Cooking oil');
const spice = item('Salt and spice mix');
const pouch = item('200 g pouch');
const carton = item('Carton (20 packets)');
const murukku = item('Murukku 200 g');

// Step 1: 60 kg flour @ Rs45/kg purchase
recordPurchase({
  supplier: 'Flour Supplier',
  userId,
  lines: [{ itemId: flour.id, qty: 60000, ratePaise: 4500 }],
});

// Step 2 & 3: production run
const runId = recordRun({
  productItemId: murukku.id,
  batches: 1,
  actualOutput: 188,
  wastagePouches: 6,
  userId,
  actualQty: {
    [flour.id]: 40000,    // 40 kg
    [oil.id]: 10500,      // 10.5 L
    [spice.id]: 1200,     // 1.2 kg
    [pouch.id]: 194,      // 188 good + 6 damaged
    [carton.id]: 9,
  },
});

// Results
console.log('--- Closing balances ---');
for (const it of [flour, oil, spice, pouch, carton, murukku]) {
  console.log(`${it.name}: ${getBalance(it.id) / it.unit_factor} ${it.display_unit}`);
}

const r = getRunReport(runId);
console.log('\n--- Variance report ---');
console.log(`Yield: ${r.yield.actual} vs ${r.yield.expected} expected, ${r.yield.pct}% ${r.yield.flagged ? 'FLAGGED' : 'ok'}`);
for (const l of r.lines) {
  console.log(`${l.name}: planned ${l.planned / l.unit_factor}, actual ${l.actual / l.unit_factor}, ${l.pct}% ${l.flagged ? 'FLAGGED' : 'ok'}`);
}