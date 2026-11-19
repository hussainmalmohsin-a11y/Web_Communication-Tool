const express = require('express');
const config = require('../config');
const { requireAuth } = require('../middleware/requireAuth');
const { canUseConversation } = require('../permissions');
const { parseId } = require('../utils/parseId');
const { joinRooms } = require('../realtime/rooms');
const conversations = require('./conversationRepo');
const { sendMessage, NOT_FOUND } = require('./messageService');
const users = require('../users/userRepo');

const router = express.Router();
router.use(requireAuth);

// Checks the body of POST /conversations. Workspace channels aren't made
// here, they come with their workspace (FR-WS-05).
function validateNew(body, me) {
  const input = body && typeof body === 'object' ? body : {};

  if (input.type === 'direct') {
    const userId = parseId(input.userId);
    if (!userId) return { errors: { userId: 'Pick a person to message.' } };
    if (userId === me.id) return { errors: { userId: 'Pick someone other than yourself.' } };
    return { values: { type: 'direct', userId } };
  }

  if (input.type === 'group') {
    const errors = {};
    const raw = Array.isArray(input.userIds) ? input.userIds : [];
    const ids = raw.map(parseId);
    // A Set drops duplicates, and the creator is always added below.
    const others = [...new Set(ids)].filter((id) => id !== me.id);

    if (ids.includes(null)) errors.userIds = 'Some of the people picked are not valid.';
    else if (others.length < 2) errors.userIds = 'Pick at least two other people for a group.';
    else if (others.length + 1 > config.maxGroupSize) {
      errors.userIds = `A group can have up to ${config.maxGroupSize} people, including you.`;
    }

    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (input.title != null && typeof input.title !== 'string') errors.title = 'Title must be text.';
    else if (title.length > 80) errors.title = 'Title must be 80 characters or less.';

    if (Object.keys(errors).length) return { errors };
    return { values: { type: 'group', others, title: title || null } };
  }

  return { errors: { type: 'Pick direct or group.' } };
}

// GET /api/conversations
router.get('/', async (req, res, next) => {
  try {
    res.json({ conversations: await conversations.listForUser(req.user.id) });
  } catch (err) {
    next(err);
  }
});

// POST /api/conversations
//   { type: 'direct', userId }
//   { type: 'group', userIds: [...], title? }
router.post('/', async (req, res, next) => {
  try {
    const { errors, values } = validateNew(req.body, req.user);
    if (errors) {
      return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
    }

    const io = req.app.get('io');

    if (values.type === 'direct') {
      const other = await users.findById(values.userId);
      if (!other || other.status !== 'active') {
        return res.status(404).json({ error: 'That person was not found.' });
      }

      const { id, created } = await conversations.findOrCreateDirect(req.user.id, other.id);
      // Put both people's open sockets in the room so the first message reaches them live.
      if (created) joinRooms(io, [req.user.id, other.id], `conversation:${id}`);

      const conversation = await conversations.getSummary(id, req.user.id);
      // 200 means "here's the one you already had", 201 means "made a new one".
      return res.status(created ? 201 : 200).json({ conversation });
    }

    const active = await users.findActiveIds(values.others);
    if (active.length !== values.others.length) {
      return res.status(404).json({ error: 'Some of these people were not found.' });
    }

    const memberIds = [req.user.id, ...values.others];
    const id = await conversations.createGroup(req.user.id, memberIds, values.title);
    joinRooms(io, memberIds, `conversation:${id}`);

    const conversation = await conversations.getSummary(id, req.user.id);
    return res.status(201).json({ conversation });
  } catch (err) {
    return next(err);
  }
});

// GET /api/conversations/:id/messages?before=<messageId> or ?after=<messageId>
// FR-MSG-04: pages of 50, newest first.
router.get('/:id/messages', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const found = id ? await conversations.findForUser(id, req.user.id) : null;
    if (!found || !canUseConversation(req.user, found.participant)) {
      return res.status(NOT_FOUND.status).json({ error: NOT_FOUND.error });
    }

    const { before, after } = req.query;
    if (before !== undefined && after !== undefined) {
      return res.status(400).json({ error: 'Use before or after, not both.' });
    }
    const cursor = before ?? after;
    if (cursor !== undefined && !parseId(cursor)) {
      return res.status(400).json({ error: 'The message id to page from is not valid.' });
    }

    const page = await conversations.listMessages(id, {
      before: before !== undefined ? parseId(before) : null,
      after: after !== undefined ? parseId(after) : null,
      limit: config.messagePageSize,
    });
    return res.json(page);
  } catch (err) {
    return next(err);
  }
});

// POST /api/conversations/:id/messages   body: { body, attachmentIds? }
// The fallback for when the socket isn't connected. Same rules as message:send.
router.post('/:id/messages', async (req, res, next) => {
  try {
    const result = await sendMessage({
      user: req.user,
      conversationId: parseId(req.params.id),
      body: req.body?.body,
      attachmentIds: req.body?.attachmentIds,
      io: req.app.get('io'),
    });
    if (result.error) {
      const { status, ...rest } = result;
      return res.status(status).json(rest);
    }
    return res.status(201).json({ message: result.message });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
