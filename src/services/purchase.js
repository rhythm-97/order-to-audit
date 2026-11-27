const db = require('../db/db');
const { addMovement } = require('./stock');
const { logAudit } = require('./audit'); 

const recordPurchase = db.transaction(({ supplier, lines, userId }) => {
  const purchaseId = db
    .prepare('INSERT INTO purchases (supplier_name, created_by) VALUES (?,?)')
    .run(supplier, userId).lastInsertRowid;

  for (const l of lines) {
    db.prepare(
      'INSERT INTO purchase_lines (purchase_id, item_id, qty_base, rate_paise) VALUES (?,?,?,?)'
    ).run(purchaseId, l.itemId, l.qty, l.ratePaise);

    addMovement({
      itemId: l.itemId,
      qty: l.qty,
      type: 'purchase',
      refTable: 'purchases',
      refId: purchaseId,
      ratePaise: l.ratePaise,
      userId,
    });
  }
  logAudit({ userId, action: 'purchase_create', entity: 'purchase', entityId: purchaseId, details: { supplier, lines: lines.length } });
  return purchaseId;
});

module.exports = { recordPurchase };