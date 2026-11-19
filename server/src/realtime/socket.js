const { Server } = require('socket.io');
const config = require('../config');
const { canUseConversation } = require('../permissions');
const { parseId } = require('../utils/parseId');
const conversations = require('../conversations/conversationRepo');
const users = require('../users/userRepo');
const { sendMessage, NOT_FOUND } = require('../conversations/messageService');

// Socket clients may or may not pass a callback (an "ack") with an event.
// This gives every handler a safe one to call either way.
function replyTo(ack) {
  return typeof ack === 'function' ? ack : () => {};
}

function attachSocket(httpServer, sessionMiddleware) {
  const io = new Server(httpServer, {
    cors: config.isProduction ? undefined : { origin: config.clientOrigin, credentials: true },
  });

  // Run the HTTP session middleware on the socket handshake. That way the
  // same login cookie authenticates both REST calls and the socket.
  io.engine.use(sessionMiddleware);

  io.use((socket, next) => {
    const userId = socket.request.session?.passport?.user;
    if (!userId) return next(new Error('unauthorized'));
    socket.data.userId = userId;
    return next();
  });

  // Look up the user's rooms here, during the handshake, instead of in
  // 'connection'. The client's 'connect' only fires after this finishes,
  // so by the time it can send anything it's already in every room it
  // belongs to. Rooms come from the database, never from the client (4.5).
  io.use(async (socket, next) => {
    try {
      // Same rules as REST (requireAuth): a deactivated account, or one
      // still on a temporary password, doesn't get a live connection.
      const account = await users.findById(socket.data.userId);
      if (!account || account.status !== 'active' || account.must_change_password) {
        return next(new Error('unauthorized'));
      }
      socket.data.rooms = await conversations.roomsForUser(socket.data.userId);
      return next();
    } catch (err) {
      return next(err);
    }
  });

  io.on('connection', (socket) => {
    const { userId } = socket.data;
    // Permission functions take a user object. Only the id matters for
    // conversations, since admins get no extra access to messages.
    const user = { id: userId };

    // Their personal room, plus every conversation and workspace room they're in.
    socket.join([`user:${userId}`, ...socket.data.rooms]);

    // message:send { conversationId, body, attachmentIds? } -> stores, then broadcasts message:new
    socket.on('message:send', async (data, ack) => {
      const reply = replyTo(ack);
      try {
        const result = await sendMessage({
          user,
          conversationId: parseId(data?.conversationId),
          body: data?.body,
          attachmentIds: data?.attachmentIds,
          io,
        });
        reply(result);
      } catch (err) {
        console.error('message:send failed', err);
        reply({ status: 500, error: 'The message could not be sent. Try again.' });
      }
    });

    // conversation:read { conversationId } -> resets the unread count (FR-MSG-06)
    socket.on('conversation:read', async (data, ack) => {
      const reply = replyTo(ack);
      try {
        const id = parseId(data?.conversationId);
        const found = id ? await conversations.findForUser(id, userId) : null;
        if (!found || !canUseConversation(user, found.participant)) return reply(NOT_FOUND);

        await conversations.markRead(id, userId);
        return reply({ ok: true });
      } catch (err) {
        console.error('conversation:read failed', err);
        return reply({ status: 500, error: 'Something went wrong. Try again.' });
      }
    });

    // typing:start { conversationId } -> relayed to the others in it (FR-MSG-08).
    // Checked against the database like every other event (FR-AUTH-06),
    // so a removed member can't keep showing up as "typing".
    socket.on('typing:start', async (data) => {
      try {
        const id = parseId(data?.conversationId);
        const found = id ? await conversations.findForUser(id, userId) : null;
        if (!found || !canUseConversation(user, found.participant)) return;

        // socket.to() skips the sender, so you don't see yourself typing.
        socket.to(`conversation:${id}`).emit('typing:start', { conversationId: id, userId });
      } catch (err) {
        console.error('typing:start failed', err);
      }
    });
  });

  return io;
}

module.exports = { attachSocket };
