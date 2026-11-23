const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const PgStore = require('connect-pg-simple')(session);

const config = require('./config');
const { pool } = require('./db/pool');
const passport = require('./auth/passport');
const authRoutes = require('./auth/routes');
const userRoutes = require('./users/routes');
const workspaceRoutes = require('./workspaces/routes');
const conversationRoutes = require('./conversations/routes');
const messageRoutes = require('./conversations/messageRoutes');
const { boardRoutes, taskRoutes, meRoutes } = require('./tasks/routes');
const { workspaceFileRoutes, fileRoutes } = require('./files/routes');
const { notFound, errorHandler } = require('./middleware/errors');

// Built separately so Socket.IO can reuse the exact same session middleware.
const sessionMiddleware = session({
  name: 'fp.sid',
  store: new PgStore({ pool, tableName: 'session' }),
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  rolling: true, // every request resets the 8 hour idle timer (FR-AUTH-04)
  cookie: {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax',
    maxAge: config.sessionIdleMs,
  },
});

function createApp() {
  const app = express();

  // Render sits behind a proxy. Without this, secure cookies never get set.
  if (config.isProduction) app.set('trust proxy', 1);

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(sessionMiddleware);
  app.use(passport.initialize());
  app.use(passport.session());

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/workspaces', workspaceRoutes);
  app.use('/api/conversations', conversationRoutes);
  app.use('/api/messages', messageRoutes);
  // After /api/workspaces: that router has no /:id/tasks route, so those
  // requests fall through to here.
  app.use('/api/workspaces/:id/tasks', boardRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/me', meRoutes);
  app.use('/api/workspaces/:id/files', workspaceFileRoutes);
  app.use('/api/files', fileRoutes);
  app.use('/api', notFound);

  // In production one Render service serves both the API and the built React app.
  const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api|\/socket\.io).*/, (req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}

module.exports = { createApp, sessionMiddleware };
