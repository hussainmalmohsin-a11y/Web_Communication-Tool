function requireAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) return next();
  return res.status(401).json({ error: 'Please log in.' });
}

function requireAdmin(req, res, next) {
  if (req.user?.system_role === 'admin') return next();
  return res.status(403).json({ error: 'Admins only.' });
}

module.exports = { requireAuth, requireAdmin };
