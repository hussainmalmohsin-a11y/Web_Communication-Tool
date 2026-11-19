// Logged in, nothing more. Only for the few routes someone with a
// temporary password still needs: who am I, change password, log out.
function requireLogin(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) return next();
  return res.status(401).json({ error: 'Please log in.' });
}

// The default for every other route. Same as requireLogin, plus
// FR-AUTH-08: a temporary password only lets you set a new one. This is
// checked here on the server, so skipping the client screen doesn't help.
function requireAuth(req, res, next) {
  return requireLogin(req, res, () => {
    if (req.user.must_change_password) {
      return res.status(403).json({
        error: 'Pick a new password before you continue.',
        code: 'password_change_required',
      });
    }
    return next();
  });
}

function requireAdmin(req, res, next) {
  if (req.user?.system_role === 'admin') return next();
  return res.status(403).json({ error: 'Admins only.' });
}

module.exports = { requireLogin, requireAuth, requireAdmin };
