const express = require('express');
const rateLimit = require('express-rate-limit');
const passport = require('./passport');
const { requireAuth } = require('../middleware/requireAuth');
const users = require('../users/userRepo');
const { validateSignup } = require('../users/validation');
const { hashPassword } = require('./passwords');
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

router.post('/logout', requireAuth, (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.session.destroy(() => {
      res.clearCookie('fp.sid');
      res.status(204).end();
    });
  });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
