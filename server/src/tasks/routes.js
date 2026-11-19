const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const { canViewWorkspace, canCreateTask, canEditTask, canDeleteTask } = require('../permissions');
const { parseId } = require('../utils/parseId');
const { emitToWorkspace } = require('../realtime/rooms');
const { loadWorkspace } = require('../workspaces/loadWorkspace');
const workspaces = require('../workspaces/workspaceRepo');
const tasks = require('./taskRepo');

// Three small routers because the SRS paths (4.4) live in three places:
//   /api/workspaces/:id/tasks   the board
//   /api/tasks/:id              one task
//   /api/me/tasks               My Tasks
const boardRoutes = express.Router({ mergeParams: true }); // mergeParams lets it read :id from the mount path
const taskRoutes = express.Router();
const meRoutes = express.Router();
[boardRoutes, taskRoutes, meRoutes].forEach((r) => r.use(requireAuth));

const STATUSES = ['todo', 'in_progress', 'in_review', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const NOT_FOUND = { error: 'Task not found.' };
const ARCHIVED = 'This workspace is archived, so its tasks cannot be changed.';

// True for a real calendar date in YYYY-MM-DD form. The round trip
// through Date catches impossible ones like 2026-02-30.
function isRealDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

// Shared by create and edit. For create (partial = false) missing fields
// get their defaults. For edit only the fields that were sent are checked,
// and changes holds just those.
function validateTask(body, { partial }) {
  const input = body && typeof body === 'object' ? body : {};
  const errors = {};
  const changes = {};
  const sent = (key) => key in input;

  if (!partial || sent('title')) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) errors.title = 'Title is required.';
    else if (title.length > 200) errors.title = 'Title must be 200 characters or less.';
    else changes.title = title;
  }

  if (sent('description')) {
    const { description } = input;
    if (description !== null && typeof description !== 'string') errors.description = 'Description must be text.';
    else if ((description || '').trim().length > 5000) errors.description = 'Description must be 5000 characters or less.';
    else changes.description = (description || '').trim() || null;
  } else if (!partial) changes.description = null;

  if (sent('priority')) {
    if (!PRIORITIES.includes(input.priority)) errors.priority = 'Pick low, medium, or high.';
    else changes.priority = input.priority;
  } else if (!partial) changes.priority = 'medium';

  // A new task always starts in To Do (UC-04), so status only counts on edit.
  if (partial && sent('status')) {
    if (!STATUSES.includes(input.status)) errors.status = 'Pick one of the four columns.';
    else changes.status = input.status;
  }

  if (sent('assigneeId')) {
    if (input.assigneeId === null || input.assigneeId === '') changes.assigneeId = null;
    else if (!parseId(input.assigneeId)) errors.assigneeId = 'Pick someone from this workspace.';
    else changes.assigneeId = parseId(input.assigneeId);
  } else if (!partial) changes.assigneeId = null;

  if (sent('dueDate')) {
    if (input.dueDate === null || input.dueDate === '') changes.dueDate = null;
    else if (!isRealDate(input.dueDate)) errors.dueDate = 'Use a real date.';
    else changes.dueDate = input.dueDate;
  } else if (!partial) changes.dueDate = null;

  return { errors: Object.keys(errors).length ? errors : null, changes };
}

// FR-TSK-03 and UC-04: the assignee has to be in the same workspace.
// Checked against the database, not trusted from the client.
async function assigneeError(workspaceId, assigneeId) {
  if (!assigneeId) return null;
  const membership = await workspaces.getMembership(workspaceId, assigneeId);
  return membership ? null : 'Pick someone from this workspace.';
}

function badRequest(res, fields) {
  return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
}

// findById adds workspace_archived for the permission check. The client
// doesn't need it, so leave it off what we send back.
function publicTask(task) {
  const rest = { ...task };
  delete rest.workspace_archived;
  return rest;
}

// Loads one task plus the caller's membership in its workspace.
// Outsiders get null (404), same rule as workspaces (AC-05 style).
async function loadTask(req) {
  const id = parseId(req.params.id);
  const task = id ? await tasks.findById(id) : null;
  if (!task) return null;

  const membership = await workspaces.getMembership(task.workspace_id, req.user.id);
  if (!canViewWorkspace(req.user, membership)) return null;

  return { task, membership, workspace: { archived: task.workspace_archived } };
}

// GET /api/workspaces/:id/tasks
boardRoutes.get('/', async (req, res, next) => {
  try {
    const found = await loadWorkspace(req);
    if (!found) return res.status(404).json({ error: 'Workspace not found.' });
    return res.json({ tasks: await tasks.listForWorkspace(found.workspace.id) });
  } catch (err) {
    return next(err);
  }
});

// POST /api/workspaces/:id/tasks   body: { title, description?, priority?, assigneeId?, dueDate? }
boardRoutes.post('/', async (req, res, next) => {
  try {
    const found = await loadWorkspace(req);
    if (!found) return res.status(404).json({ error: 'Workspace not found.' });

    const { workspace, membership } = found;
    if (!canCreateTask(req.user, membership, workspace)) {
      return res.status(403).json({
        error: workspace.archived ? ARCHIVED : 'Only members of this workspace can add tasks.',
      });
    }

    const { errors, changes } = validateTask(req.body, { partial: false });
    if (errors) return badRequest(res, errors);

    const assigneeProblem = await assigneeError(workspace.id, changes.assigneeId);
    if (assigneeProblem) return badRequest(res, { assigneeId: assigneeProblem });

    const task = await tasks.create({ ...changes, workspaceId: workspace.id, createdBy: req.user.id });
    emitToWorkspace(req.app.get('io'), workspace.id, 'task:created', { task });
    return res.status(201).json({ task });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/tasks/:id   body: any task fields + updatedAt (the version you last saw)
taskRoutes.patch('/:id', async (req, res, next) => {
  try {
    const found = await loadTask(req);
    if (!found) return res.status(404).json(NOT_FOUND);

    const { task, membership, workspace } = found;
    if (!canEditTask(req.user, task, membership, workspace)) {
      return res.status(403).json({
        error: workspace.archived
          ? ARCHIVED
          : 'Only the person who created this task, its assignee, or a workspace owner can change it.',
      });
    }

    const { errors, changes } = validateTask(req.body, { partial: true });
    if (errors) return badRequest(res, errors);
    if (Object.keys(changes).length === 0) {
      return res.status(400).json({ error: 'Nothing to change.' });
    }

    // UC-05: without the version they last saw, we can't tell whether
    // someone else changed the task in between.
    const updatedAt = req.body?.updatedAt;
    if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) {
      return res.status(400).json({ error: 'Reload the board and try again.' });
    }

    if ('assigneeId' in changes) {
      const assigneeProblem = await assigneeError(task.workspace_id, changes.assigneeId);
      if (assigneeProblem) return badRequest(res, { assigneeId: assigneeProblem });
    }

    const updated = await tasks.update(task.id, changes, updatedAt);
    if (!updated) {
      // Either someone saved first, or it was deleted. Tell the two apart.
      const current = await tasks.findById(task.id);
      if (!current) return res.status(404).json({ error: 'This task was deleted.' });
      return res.status(409).json({
        error: 'Someone else changed this task. Showing the latest version.',
        task: publicTask(current),
      });
    }

    emitToWorkspace(req.app.get('io'), task.workspace_id, 'task:updated', { task: updated });
    return res.json({ task: updated });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/tasks/:id
taskRoutes.delete('/:id', async (req, res, next) => {
  try {
    const found = await loadTask(req);
    if (!found) return res.status(404).json(NOT_FOUND);

    const { task, membership, workspace } = found;
    if (!canDeleteTask(req.user, task, membership, workspace)) {
      return res.status(403).json({
        error: workspace.archived
          ? ARCHIVED
          : 'Only the person who created this task or a workspace owner can delete it.',
      });
    }

    await tasks.remove(task.id);
    emitToWorkspace(req.app.get('io'), task.workspace_id, 'task:deleted', { taskId: task.id });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

// GET /api/me/tasks (FR-TSK-07)
meRoutes.get('/tasks', async (req, res, next) => {
  try {
    res.json({ tasks: await tasks.listForAssignee(req.user.id) });
  } catch (err) {
    next(err);
  }
});

module.exports = { boardRoutes, taskRoutes, meRoutes };
