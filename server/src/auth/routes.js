const express = require('express');
const rateLimit = require('express-rate-limit');
const passport = require('./passport');
const { requireLogin } = require('../middleware/requireAuth');
const users = require('../users/userRepo');
const { validateSignup } = require('../users/validation');
const { hashPassword, checkPassword, validatePassword } = require('./passwords');
const config = require('../config');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts from this address. Try again later.' },
});

router.post('/login', loginLimiter, (req, res, next) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  passport.authenticate('local', (err, user, info) => {
    if (err) return next(err);
    if (!user) {
      return res.status(info?.locked ? 423 : 401).json({ error: info?.message });
    }
    // req.login regenerates the session id, which blocks session fixation.
    req.login(user, async (loginErr) => {
      if (loginErr) return next(loginErr);
      try {
        return res.json({ user: await users.findById(user.id) });
      } catch (dbErr) {
        return next(dbErr);
      }
    });
  })(req, res, next);
});

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: config.isTest ? 1000 : 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign up attempts from this address. Try again later.' },
});

router.post('/signup', signupLimiter, async (req, res, next) => {
  const { errors, values } = validateSignup(req.body);
  if (errors) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
  }

  try {
    const existing = await users.findByEmail(values.email);
    if (existing) {
      return res.status(409).json({
        error: 'An account with this email already exists.',
        fields: { email: 'This email is already registered. Try logging in.' },
      });
    }

    // New accounts are always standard users. Admins are only made by an admin.
    const user = await users.create({
      email: values.email,
      passwordHash: await hashPassword(values.password),
      fullName: values.fullName,
      department: values.department,
    });

    req.login({ id: user.id }, (loginErr) => {
      if (loginErr) return next(loginErr);
      return res.status(201).json({ user });
    });
  } catch (err) {
    // Two sign ups with the same email at the same moment: the unique index catches it.
    if (err.code === '23505') {
      return res.status(409).json({
        error: 'An account with this email already exists.',
        fields: { email: 'This email is already registered. Try logging in.' },
      });
    }
    return next(err);
  }
});

const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again later.' },
});

// POST /api/auth/password   body: { currentPassword, newPassword }
// FR-AUTH-07, and the required step after a temporary password (FR-AUTH-08).
// Asking for the current password means someone who finds an unlocked
// screen can't quietly take over the account.
router.post('/password', requireLogin, passwordLimiter, async (req, res, next) => {
  const { currentPassword, newPassword } = req.body || {};
  const fields = {};
  if (typeof currentPassword !== 'string' || !currentPassword) fields.currentPassword = 'Enter your current password.';
  const newError = validatePassword(newPassword);
  if (newError) fields.newPassword = newError;
  else if (newPassword === currentPassword) fields.newPassword = 'Pick a password different from your current one.';
  if (Object.keys(fields).length) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
  }

  try {
    const hash = await users.findPasswordHash(req.user.id);
    if (!(await checkPassword(currentPassword, hash))) {
      return res.status(400).json({
        error: 'Please fix the highlighted fields.',
        fields: { currentPassword: 'That is not your current password.' },
      });
    }

    const user = await users.setPassword(req.user.id, await hashPassword(newPassword), false);
    // Sign out every other device, in case the old password was known to
    // someone else. This browser stays logged in.
    await users.deleteSessions(req.user.id, req.sessionID);
    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireLogin, (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.session.destroy(() => {
      res.clearCookie('fp.sid');
      res.status(204).end();
    });
  });
});

router.get('/me', requireLogin, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
