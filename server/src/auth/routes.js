const express = require('express');
const rateLimit = require('express-rate-limit');
const passport = require('./passport');
const { requireAuth } = require('../middleware/requireAuth');
const users = require('../users/userRepo');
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
