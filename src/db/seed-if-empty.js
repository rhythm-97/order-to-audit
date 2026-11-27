const db = require('./db');

const users = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
if (users === 0) {
  require('./seed');
} else {
  console.log('Database already has data, skipping seed');
}