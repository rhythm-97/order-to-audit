-- USERS (login, roles)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('salesman','admin','production','accountant','owner'))
);

-- CUSTOMERS (retailer / distributor)
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('retailer','distributor')),
  gstin TEXT,
  state TEXT NOT NULL            -- GST CGST/SGST vs IGST decide panna
);

-- ITEMS: raw material, packaging, finished goods ellam inge
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('raw','packaging','finished')),
  base_unit TEXT NOT NULL,       -- g, ml, pcs (DB-la idhula thaan store)
  display_unit TEXT NOT NULL,    -- kg, L, pcs (screen-la kaatta)
  unit_factor INTEGER NOT NULL   -- 1 kg = 1000 g -> 1000 ; pcs -> 1
);

-- PRODUCTS: sell panra items-oda extra details
CREATE TABLE IF NOT EXISTS products (
  item_id INTEGER PRIMARY KEY REFERENCES items(id),
  price_paise INTEGER NOT NULL,       -- 50 rupee = 5000
  hsn_code TEXT NOT NULL,
  gst_rate_percent INTEGER NOT NULL,  -- 5
  packs_per_carton INTEGER NOT NULL DEFAULT 1
);

-- BOM: recipe header
CREATE TABLE IF NOT EXISTS bom (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_item_id INTEGER NOT NULL REFERENCES items(id),
  expected_yield INTEGER NOT NULL      -- 1 batch = 200 packets
);

-- BOM LINES: recipe-la enna enna, evlo
CREATE TABLE IF NOT EXISTS bom_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bom_id INTEGER NOT NULL REFERENCES bom(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  qty_base INTEGER NOT NULL            -- base unit-la (grams/ml/pcs)
);

-- STOCK LEDGER: idhu thaan heart. Stock ethuvum overwrite aagaadhu.
CREATE TABLE IF NOT EXISTS stock_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  qty_base INTEGER NOT NULL,           -- + in, - out
  movement_type TEXT NOT NULL,         -- opening, purchase, production_issue, production_output, sale, adjustment
  ref_table TEXT,                      -- eg: 'production_runs'
  ref_id INTEGER,                      -- andha row-oda id
  rate_paise INTEGER,                  -- per display unit (eg: Rs45/kg = 4500), costing-ku
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- PURCHASES
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_name TEXT NOT NULL,
  purchase_date TEXT NOT NULL DEFAULT (date('now')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  qty_base INTEGER NOT NULL,
  rate_paise INTEGER NOT NULL          -- per display unit (Rs45/kg = 4500)
);

-- PRODUCTION RUNS
CREATE TABLE IF NOT EXISTS production_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_item_id INTEGER NOT NULL REFERENCES items(id),
  bom_id INTEGER NOT NULL REFERENCES bom(id),
  batches INTEGER NOT NULL DEFAULT 1,
  expected_output INTEGER NOT NULL,
  actual_output INTEGER NOT NULL,
  wastage_pouches INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS production_run_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES production_runs(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  planned_qty_base INTEGER NOT NULL,   -- BOM padi evlo aagirukkanum
  actual_qty_base INTEGER NOT NULL     -- unmaiya evlo use aachu
);

-- ORDERS
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  salesman_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'submitted'
       CHECK (status IN ('submitted','approved','rejected','invoiced','dispatched','cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_item_id INTEGER NOT NULL REFERENCES items(id),
  qty INTEGER NOT NULL,
  price_paise INTEGER NOT NULL
);

-- INVOICES (posted invoice delete aagaadhu, cancel mattum)
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_no TEXT NOT NULL UNIQUE,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  invoice_date TEXT NOT NULL,
  place_of_supply TEXT NOT NULL,
  taxable_paise INTEGER NOT NULL,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','cancelled')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  product_item_id INTEGER NOT NULL REFERENCES items(id),
  hsn_code TEXT NOT NULL,
  qty INTEGER NOT NULL,
  price_paise INTEGER NOT NULL,
  taxable_paise INTEGER NOT NULL,
  gst_rate_percent INTEGER NOT NULL,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0
);

-- PAYMENTS
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  amount_paise INTEGER NOT NULL,
  payment_date TEXT NOT NULL DEFAULT (date('now')),
  mode TEXT NOT NULL DEFAULT 'cash',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- RUN OVERHEADS (labour, gas, power)
CREATE TABLE IF NOT EXISTS run_overheads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES production_runs(id),
  kind TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- AUDIT LOG (append-only: insert mattum, update/delete code-la illa)
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- CREDIT NOTES
CREATE TABLE IF NOT EXISTS credit_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credit_note_no TEXT NOT NULL UNIQUE,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  note_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  taxable_paise INTEGER NOT NULL,
  cgst_paise INTEGER NOT NULL,
  sgst_paise INTEGER NOT NULL,
  igst_paise INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);