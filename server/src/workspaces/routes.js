const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const { canViewWorkspace } = require('../permissions');
const workspaces = require('./workspaceRepo');

const router = express.Router();
router.use(requireAuth);

const TYPES = ['department', 'committee'];

function validateWorkspace(body) {
  const errors = {};
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const type = body?.type;
  const description = typeof body?.description === 'string' ? body.description.trim() : '';

  if (!name) errors.name = 'Name is required.';
  else if (name.length > 80) errors.name = 'Name must be 80 characters or less.';

  if (!TYPES.includes(type)) errors.type = 'Pick department or committee.';

  if (description.length > 500) errors.description = 'Description must be 500 characters or less.';

  return {
    errors: Object.keys(errors).length ? errors : null,
    values: { name, type, description: description || null },
  };
}

router.get('/', async (req, res, next) => {
  try {
    res.json({ workspaces: await workspaces.listForUser(req.user) });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  const { errors, values } = validateWorkspace(req.body);
  if (errors) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
  }

  try {
    const workspace = await workspaces.create({ ...values, userId: req.user.id });
    return res.status(201).json({ workspace });
  } catch (err) {
    // the unique index on lower(name)
    if (err.code === '23505') {
      return res.status(409).json({
        error: 'A workspace with this name already exists.',
        fields: { name: 'That name is taken. Try another.' },
      });
    }
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  // Bad ids get the same 404 as missing ones.
  if (!Number.isInteger(id) || id < 1) return res.status(404).json({ error: 'Workspace not found.' });

  try {
    const workspace = await workspaces.findById(id);
    const membership = workspace ? await workspaces.getMembership(id, req.user.id) : null;

    // Outsiders get 404, not 403, so they can't find out which workspaces exist.
    if (!workspace || !canViewWorkspace(req.user, membership)) {
      return res.status(404).json({ error: 'Workspace not found.' });
    }

    const members = await workspaces.listMembers(id);
    return res.json({ workspace: { ...workspace, role: membership?.role || null }, members });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
