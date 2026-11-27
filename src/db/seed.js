const db = require('./db');
const { hashPassword } = require('../auth/password');

const seed = db.transaction(() => {
  // 1. Rerun panna pazhaya data clear
  for (const t of [
    'credit_notes',
    'audit_log',
    'run_overheads',
    'payments',
    'invoice_items',
    'invoices',
    'order_items',
    'orders',
    'production_run_lines',
    'production_runs',
    'purchase_lines',
    'purchases',
    'stock_ledger',
    'bom_lines',
    'bom',
    'products',
    'items',
    'customers',
    'users',
  ]) {
    db.prepare(`DELETE FROM ${t}`).run();
  }
  db.prepare('DELETE FROM sqlite_sequence').run();

  // 2. Users (test logins)
  const addUser = db.prepare(
    'INSERT INTO users (name, username, password_hash, role) VALUES (?,?,?,?)'
  );
  addUser.run('Salesman A', 'salesman_a', hashPassword('pass123'), 'salesman');
  addUser.run('Salesman B', 'salesman_b', hashPassword('pass123'), 'salesman');
  addUser.run('Factory Admin', 'admin', hashPassword('pass123'), 'admin');
  addUser.run('Production Supervisor', 'production', hashPassword('pass123'), 'production');
  addUser.run('Accountant', 'accountant', hashPassword('pass123'), 'accountant');
  addUser.run('Owner', 'owner', hashPassword('pass123'), 'owner');

  // 3. Customers
  const addCust = db.prepare(
    'INSERT INTO customers (name, type, gstin, state) VALUES (?,?,?,?)'
  );
  addCust.run('Retailer A', 'retailer', '33AAAAA0000A1Z5', 'Tamil Nadu');
  addCust.run('Distributor B', 'distributor', '29BBBBB0000B1Z5', 'Karnataka');

  // 4. Items
  const addItem = db.prepare(
    'INSERT INTO items (name, type, base_unit, display_unit, unit_factor) VALUES (?,?,?,?,?)'
  );
  const flour = addItem.run('Flour', 'raw', 'g', 'kg', 1000).lastInsertRowid;
  const oil = addItem.run('Cooking oil', 'raw', 'ml', 'L', 1000).lastInsertRowid;
  const spice = addItem.run('Salt and spice mix', 'raw', 'g', 'kg', 1000).lastInsertRowid;
  const pouch = addItem.run('200 g pouch', 'packaging', 'pcs', 'pcs', 1).lastInsertRowid;
  const carton = addItem.run('Carton (20 packets)', 'packaging', 'pcs', 'pcs', 1).lastInsertRowid;
  const murukku = addItem.run('Murukku 200 g', 'finished', 'pcs', 'packet', 1).lastInsertRowid;

  // 5. Product details (Rs 50 = 5000 paise, GST 5%)
  db.prepare(
    'INSERT INTO products (item_id, price_paise, hsn_code, gst_rate_percent, packs_per_carton) VALUES (?,?,?,?,?)'
  ).run(murukku, 5000, '21069099', 5, 20);

  // 6. BOM: 1 batch = 200 packets
  const bomId = db
    .prepare('INSERT INTO bom (product_item_id, expected_yield) VALUES (?,?)')
    .run(murukku, 200).lastInsertRowid;

  const addLine = db.prepare(
    'INSERT INTO bom_lines (bom_id, item_id, qty_base) VALUES (?,?,?)'
  );
  addLine.run(bomId, flour, 40000);
  addLine.run(bomId, oil, 10000);
  addLine.run(bomId, spice, 1200);
  addLine.run(bomId, pouch, 200);
  addLine.run(bomId, carton, 10);

  // 7. Opening stock (ledger-la 'opening' movement)
  const addOpening = db.prepare(
    `INSERT INTO stock_ledger (item_id, qty_base, movement_type, rate_paise)
     VALUES (?, ?, 'opening', ?)`
  );
  addOpening.run(flour, 100000, 4200);
  addOpening.run(oil, 30000, 14000);
  addOpening.run(spice, 5000, 20000);
  addOpening.run(pouch, 500, 250);
  addOpening.run(carton, 30, 1500);
  addOpening.run(murukku, 50, null);
});

seed();

// Verify: ledger-la irundhu balance kanakku
const rows = db
  .prepare(
    `SELECT i.name, i.display_unit, i.unit_factor,
            COALESCE(SUM(l.qty_base), 0) AS bal
     FROM items i LEFT JOIN stock_ledger l ON l.item_id = i.id
     GROUP BY i.id ORDER BY i.id`
  )
  .all();

console.log('Seed done. Opening stock:');
rows.forEach((r) => {
  console.log(` - ${r.name}: ${r.bal / r.unit_factor} ${r.display_unit}`);
});