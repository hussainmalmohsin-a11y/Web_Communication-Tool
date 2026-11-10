const { Server } = require('socket.io');
const config = require('../config');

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

  io.on('connection', (socket) => {
    // Personal room for notifications meant for one user.
    socket.join(`user:${socket.data.userId}`);

    // Conversation and workspace rooms get joined here once those
    // features exist. Every join has to be checked against membership
    // in the database first (section 4.5 of the design doc).
  });

  return io;
}

module.exports = { attachSocket };
