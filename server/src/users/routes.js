const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const users = require('./userRepo');

const router = express.Router();
router.use(requireAuth);

// GET /api/users?q=sam
// The directory (FR-USR-05). Any logged in user can search it. Returns at
// most 20 people so a short search like "a" doesn't dump the whole table.
router.get('/', async (req, res, next) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length > 100) return res.status(400).json({ error: 'Search text is too long.' });

  try {
    return res.json({ users: await users.search(q) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
