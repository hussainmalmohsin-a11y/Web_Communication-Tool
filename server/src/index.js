const http = require('http');
const config = require('./config');
const { createApp, sessionMiddleware } = require('./app');
const { attachSocket } = require('./realtime/socket');

const app = createApp();
const server = http.createServer(app);
const io = attachSocket(server, sessionMiddleware);
app.set('io', io);

server.listen(config.port, () => {
  console.log(`server listening on http://localhost:${config.port}`);
});
