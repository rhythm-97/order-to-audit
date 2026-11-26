const express = require('express');
const db = require('../db/db');
const { verifyPassword } = require('../auth/password');

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};

  const user = db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(String(username || ''));

  // Username thappaa, password thappaa nu solla koodadhu. Rendukkum ore message.
  if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
    return res.status(401).json({ error: 'Wrong username or password' });
  }

  // Login aana udane pudhu session id (session fixation attack-a thadukkum)
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Session error' });
    req.session.user = { id: user.id, name: user.name, role: user.role };
    res.json(req.session.user);
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

router.get('/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Not logged in' });
  res.json(req.session.user);
});

module.exports = router;