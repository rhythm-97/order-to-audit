// Login pannirukkaanaa nu check
function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Please login' });
  }
  next();
}

// Role-padi access. Example: requireRole('admin', 'owner')
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ error: 'Please login' });
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).json({ error: 'Your role is not allowed to do this' });
    }
    next();
  };
}

module.exports = { requireLogin, requireRole };