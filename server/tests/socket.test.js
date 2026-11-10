const http = require('http');
const request = require('supertest');
const { io: connect } = require('socket.io-client');
const { createApp, sessionMiddleware } = require('../src/app');
const { attachSocket } = require('../src/realtime/socket');
const { pool, resetDb, makeUser } = require('./helpers/db');

let server;
let io;
let url;

beforeAll((done) => {
  const app = createApp();
  server = http.createServer(app);
  io = attachSocket(server, sessionMiddleware);
  server.listen(0, () => {
    url = `http://localhost:${server.address().port}`;
    done();
  });
});

beforeEach(resetDb);

afterAll(async () => {
  io.close();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

function connectWith(cookie) {
  return connect(url, {
    transports: ['websocket'],
    extraHeaders: cookie ? { cookie } : {},
    reconnection: false,
  });
}

test('a socket without a login is refused', (done) => {
  const socket = connectWith(null);
  socket.on('connect_error', (err) => {
    expect(err.message).toBe('unauthorized');
    socket.close();
    done();
  });
});

test('a logged-in user connects with the same cookie as the REST API', async () => {
  const user = await makeUser();
  const login = await request(server)
    .post('/api/auth/login')
    .send({ email: user.email, password: user.password });
  const cookie = login.headers['set-cookie'][0].split(';')[0];

  const socket = connectWith(cookie);
  await new Promise((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  expect(socket.connected).toBe(true);
  socket.close();
});
