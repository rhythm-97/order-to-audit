const db = require('../db/db');

function logAudit({ userId, action, entity, entityId = null, details = null }) {
  db.prepare(
    'INSERT INTO audit_log (user_id, action, entity, entity_id, details) VALUES (?,?,?,?,?)'
  ).run(userId, action, entity, entityId, details ? JSON.stringify(details) : null);
}

module.exports = { logAudit };