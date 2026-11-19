const config = require('../config');
const { canUseConversation, canSendMessage } = require('../permissions');
const { parseId } = require('../utils/parseId');
const conversations = require('./conversationRepo');

// Sending a message has two doors: the socket event message:send and the
// REST fallback POST /conversations/:id/messages. Both call this, so the
// rules live in one place and can't drift apart (section 4.1).
//
// Returns { message } on success, or { status, error } for the caller to
// turn into an HTTP response or a socket reply.

const NOT_FOUND = { status: 404, error: 'Conversation not found.' };

// A message needs text, a file, or both. Text alone is capped.
function validateBody(body, hasFiles) {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text && !hasFiles) return { error: 'Type a message first.' };
  if (text.length > config.maxMessageLength) {
    return { error: `Messages can be up to ${config.maxMessageLength} characters.` };
  }
  return { text };
}

// Turns the attachmentIds from the client into a clean list of ids, or an error.
function readAttachmentIds(value) {
  if (value === undefined || value === null) return { ids: [] };
  if (!Array.isArray(value)) return { error: 'Attachments must be a list of file ids.' };
  const ids = [...new Set(value.map(parseId))];
  if (ids.includes(null)) return { error: 'One of the attached files is not valid.' };
  if (ids.length > config.maxAttachmentsPerMessage) {
    return { error: `A message can carry up to ${config.maxAttachmentsPerMessage} files.` };
  }
  return { ids };
}

async function sendMessage({ user, conversationId, body, attachmentIds, io }) {
  // Outsiders get 404, not 403, so guessing ids tells them nothing (AC-05).
  const found = conversationId ? await conversations.findForUser(conversationId, user.id) : null;
  if (!found || !canUseConversation(user, found.participant)) return NOT_FOUND;

  if (!canSendMessage(user, found.participant, found.conversation)) {
    return { status: 403, error: 'This workspace is archived, so its chat is read-only.' };
  }

  const attached = readAttachmentIds(attachmentIds);
  if (attached.error) return { status: 400, error: attached.error };
  // FR-FIL-01: files belong to a workspace, so only its chat can carry them.
  if (attached.ids.length > 0 && found.conversation.type !== 'workspace') {
    return { status: 400, error: 'Files can only be shared in workspace chats.' };
  }

  const { text, error } = validateBody(body, attached.ids.length > 0);
  if (error) return { status: 400, error, fields: { body: error } };

  const message = await conversations.insertMessage(conversationId, user.id, text, attached.ids);
  if (!message) {
    return { status: 400, error: 'One of the files could not be attached. Upload it again and resend.' };
  }
  // Replying means you've seen what came before it.
  await conversations.markRead(conversationId, user.id);

  // Stored first, broadcast second (section 4.5). Anything that shows up
  // on someone's screen is already safe in history.
  if (io) io.to(`conversation:${conversationId}`).emit('message:new', message);
  return { message };
}

module.exports = { sendMessage, NOT_FOUND };
