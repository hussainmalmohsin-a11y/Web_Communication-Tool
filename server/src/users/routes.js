const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/requireAuth');
const { parseId } = require('../utils/parseId');
const { disconnectUser } = require('../realtime/rooms');
const { generateTempPassword, hashTempPassword } = require('../auth/passwords');
const { validateUserFields } = require('./validation');
const { importUsers } = require('./importUsers');
const users = require('./userRepo');

const router = express.Router();
router.use(requireAuth);

const ADMIN_FIELDS = ['fullName', 'email', 'department', 'systemRole', 'status'];
const SELF_FIELDS = ['fullName', 'department']; // FR-USR-03
const EMAIL_TAKEN = {
  error: 'An account with this email already exists.',
  fields: { email: 'This email is already in use.' },
};

function badRequest(res, fields) {
  return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
}

// Signs someone out everywhere: their stored sessions and their open sockets.
async function signOutEverywhere(req, userId) {
  await users.deleteSessions(userId);
  disconnectUser(req.app.get('io'), userId);
}

// GET /api/users?q=sam           the directory (FR-USR-05), active people, max 20
// GET /api/users?all=1&q=sam     admins only: everyone, for the Admin screen
router.get('/', async (req, res, next) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length > 100) return res.status(400).json({ error: 'Search text is too long.' });

  try {
    if (req.query.all) {
      if (req.user.system_role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
      return res.json({ users: await users.listAll(q) });
    }
    return res.json({ users: await users.search(q) });
  } catch (err) {
    return next(err);
  }
});

// POST /api/users   body: { fullName, email, department?, systemRole? }
// FR-USR-01. The response carries the temporary password, the only time
// anyone sees it, so the admin can pass it on (FR-AUTH-08).
router.post('/', requireAdmin, async (req, res, next) => {
  const { errors, changes } = validateUserFields(req.body, {
    partial: false,
    allowed: ['fullName', 'email', 'department', 'systemRole'],
  });
  if (errors) return badRequest(res, errors);

  try {
    const temporaryPassword = generateTempPassword();
    const user = await users.create({
      ...changes,
      passwordHash: await hashTempPassword(temporaryPassword),
      mustChangePassword: true,
    });
    return res.status(201).json({ user, temporaryPassword });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json(EMAIL_TAKEN);
    return next(err);
  }
});

// POST /api/users/import   body: { csv: "name,email,department\n..." }
// UC-07 / FR-USR-04. The browser reads the file and sends its text, so no
// file upload handling is needed here.
router.post('/import', requireAdmin, async (req, res, next) => {
  if (typeof req.body?.csv !== 'string' || !req.body.csv.trim()) {
    return res.status(400).json({ error: 'Choose a CSV file to import.' });
  }
  try {
    const result = await importUsers(req.body.csv);
    if (result.error) return res.status(400).json({ error: result.error });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/users/:id
// Admins edit anyone, including role and status (FR-USR-02).
// Everyone else can only edit their own name and department (FR-USR-03).
router.patch('/:id', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: 'User not found.' });

  const isAdmin = req.user.system_role === 'admin';
  if (!isAdmin && id !== req.user.id) return res.status(403).json({ error: 'Admins only.' });

  const { errors, changes } = validateUserFields(req.body, {
    partial: true,
    allowed: isAdmin ? ADMIN_FIELDS : SELF_FIELDS,
  });
  if (errors) return badRequest(res, errors);
  if (Object.keys(changes).length === 0) return res.status(400).json({ error: 'Nothing to change.' });

  try {
    const result = await users.update(id, changes);
    if (result === 'not_found') return res.status(404).json({ error: 'User not found.' });
    if (result === 'last_admin') {
      return res.status(409).json({
        error: 'The platform needs at least one active admin. Make someone else an admin first.',
      });
    }

    // FR-USR-02: a deactivated person is out right away, not at their next
    // login. Their messages and tasks stay (users are never deleted).
    if (changes.status === 'deactivated') await signOutEverywhere(req, id);
    return res.json({ user: result });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json(EMAIL_TAKEN);
    return next(err);
  }
});

// POST /api/users/:id/reset-password
// FR-AUTH-08: a new one-time temporary password. Their old sessions end,
// since a reset usually means the old password can't be trusted.
router.post('/:id/reset-password', requireAdmin, async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: 'User not found.' });

  try {
    const temporaryPassword = generateTempPassword();
    const user = await users.setPassword(id, await hashTempPassword(temporaryPassword), true);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    await signOutEverywhere(req, id);
    return res.json({ user, temporaryPassword });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
