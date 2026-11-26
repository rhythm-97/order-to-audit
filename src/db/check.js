const db = require('./db');
const tables = db.prepare(
  "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
).all();
console.log('Tables created:');
tables.forEach(t => console.log(' -', t.name));