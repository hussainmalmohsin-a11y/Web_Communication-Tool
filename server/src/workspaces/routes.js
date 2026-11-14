const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const { canViewWorkspace, canManageMembers } = require('../permissions');
const workspaces = require('./workspaceRepo');
const users = require('../users/userRepo');

const router = express.Router();
router.use(requireAuth);

const TYPES = ['department', 'committee'];
const NOT_FOUND = { error: 'Workspace not found.' };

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

// Turns "12" into 12. Anything that isn't a positive whole number gives null.
function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Loads the workspace and the caller's membership for any /:id route.
// Returns null when the caller shouldn't know the workspace exists.
// Outsiders get 404, not 403, so they can't find out which workspaces exist.
async function loadWorkspace(req) {
  const id = parseId(req.params.id);
  if (!id) return null;

  const workspace = await workspaces.findById(id);
  if (!workspace) return null;

  const membership = await workspaces.getMembership(id, req.user.id);
  if (!canViewWorkspace(req.user, membership)) return null;

  return { workspace, membership };
}

// Tells people about membership changes in real time (section 4.5).
// The added or removed person hears it in their own room, and everyone
// else hears it in the workspace room. io is missing in tests, so skip it.
function announce(req, event, workspaceId, userId, payload) {
  const io = req.app.get('io');
  if (!io) return;
  io.to(`user:${userId}`).to(`workspace:${workspaceId}`).emit(event, { workspaceId, ...payload });
}

// Picks the right 403 message when someone can't change the member list.
function cannotManageReason(workspace) {
  return workspace.archived
    ? 'This workspace is archived, so its members cannot be changed.'
    : 'Only the workspace owner can change members.';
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
  try {
    const found = await loadWorkspace(req);
    if (!found) return res.status(404).json(NOT_FOUND);

    const { workspace, membership } = found;
    const members = await workspaces.listMembers(workspace.id);
    return res.json({ workspace: { ...workspace, role: membership?.role || null }, members });
  } catch (err) {
    return next(err);
  }
});

// POST /api/workspaces/:id/members   body: { userId }
router.post('/:id/members', async (req, res, next) => {
  try {
    const found = await loadWorkspace(req);
    if (!found) return res.status(404).json(NOT_FOUND);

    const { workspace, membership } = found;
    if (!canManageMembers(req.user, membership, workspace)) {
      return res.status(403).json({ error: cannotManageReason(workspace) });
    }

    const userId = parseId(req.body?.userId);
    if (!userId) {
      return res.status(400).json({ error: 'Pick a person to add.', fields: { userId: 'Pick a person to add.' } });
    }

    // Deactivated accounts can't log in, so there's no point adding them.
    const person = await users.findById(userId);
    if (!person || person.status !== 'active') {
      return res.status(404).json({ error: 'That person was not found.' });
    }

    const member = await workspaces.addMember(workspace.id, userId);
    announce(req, 'member:added', workspace.id, userId, { member });
    return res.status(201).json({ member });
  } catch (err) {
    // primary key on (workspace_id, user_id)
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That person is already a member.' });
    }
    return next(err);
  }
});

// DELETE /api/workspaces/:id/members/:userId
router.delete('/:id/members/:userId', async (req, res, next) => {
  try {
    const found = await loadWorkspace(req);
    if (!found) return res.status(404).json(NOT_FOUND);

    const { workspace, membership } = found;
    if (!canManageMembers(req.user, membership, workspace)) {
      return res.status(403).json({ error: cannotManageReason(workspace) });
    }

    const userId = parseId(req.params.userId);
    const result = userId ? await workspaces.removeMember(workspace.id, userId) : 'not_member';

    if (result === 'not_member') {
      return res.status(404).json({ error: 'That person is not a member of this workspace.' });
    }
    if (result === 'last_owner') {
      // FR-WS-06
      return res.status(409).json({
        error: 'A workspace needs at least one owner, so the last owner cannot be removed.',
      });
    }

    announce(req, 'member:removed', workspace.id, userId, { userId });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
