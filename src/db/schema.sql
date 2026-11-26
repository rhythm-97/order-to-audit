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