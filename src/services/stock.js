const db = require('../db/db');

// Balance = ledger-la ella movements-oda sum. Overwrite illa.
function getBalance(itemId) {
  const row = db
    .prepare('SELECT COALESCE(SUM(qty_base), 0) AS bal FROM stock_ledger WHERE item_id = ?')
    .get(itemId);
  return row.bal;
}

// Ovvoru stock movement-um inge thaan ledger-la poguthu
function addMovement({ itemId, qty, type, refTable, refId, ratePaise = null, userId = null }) {
  db.prepare(
    `INSERT INTO stock_ledger
     (item_id, qty_base, movement_type, ref_table, ref_id, rate_paise, created_by)
     VALUES (?,?,?,?,?,?,?)`
  ).run(itemId, qty, type, refTable, refId, ratePaise, userId);
}

function getItemByName(name) {
  return db.prepare('SELECT * FROM items WHERE name = ?').get(name);
}

module.exports = { getBalance, addMovement, getItemByName };