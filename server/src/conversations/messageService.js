const config = require('../config');
const { canUseConversation, canSendMessage } = require('../permissions');
const conversations = require('./conversationRepo');

// Sending a message has two doors: the socket event message:send and the
// REST fallback POST /conversations/:id/messages. Both call this, so the
// rules live in one place and can't drift apart (section 4.1).
//
// Returns { message } on success, or { status, error } for the caller to
// turn into an HTTP response or a socket reply.

const NOT_FOUND = { status: 404, error: 'Conversation not found.' };

function validateBody(body) {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) return { error: 'Type a message first.' };
  if (text.length > config.maxMessageLength) {
    return { error: `Messages can be up to ${config.maxMessageLength} characters.` };
  }
  return { text };
}

async function sendMessage({ user, conversationId, body, io }) {
  // Outsiders get 404, not 403, so guessing ids tells them nothing (AC-05).
  const found = conversationId ? await conversations.findForUser(conversationId, user.id) : null;
  if (!found || !canUseConversation(user, found.participant)) return NOT_FOUND;

  if (!canSendMessage(user, found.participant, found.conversation)) {
    return { status: 403, error: 'This workspace is archived, so its chat is read-only.' };
  }

  const { text, error } = validateBody(body);
  if (error) return { status: 400, error, fields: { body: error } };

  const message = await conversations.insertMessage(conversationId, user.id, text);
  // Replying means you've seen what came before it.
  await conversations.markRead(conversationId, user.id);

  // Stored first, broadcast second (section 4.5). Anything that shows up
  // on someone's screen is already safe in history.
  if (io) io.to(`conversation:${conversationId}`).emit('message:new', message);
  return { message };
}

module.exports = { sendMessage, NOT_FOUND };
