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
  app.set('io', io); // index.js does this in the real server, so routes can emit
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

// Logs in through the real server and returns the agent plus the cookie,
// so the same person can use REST and a socket.
async function loginOnServer(overrides) {
  const user = await makeUser(overrides);
  const agent = request.agent(server);
  const res = await agent.post('/api/auth/login').send({ email: user.email, password: user.password });
  return { user, agent, cookie: res.headers['set-cookie'][0].split(';')[0] };
}

test('a member hears member:updated in their own room when promoted', async () => {
  const owner = await loginOnServer({ email: 'owner@example.edu' });
  const member = await loginOnServer({ email: 'member@example.edu' });
  const created = await owner.agent.post('/api/workspaces').send({ name: 'Library Committee', type: 'committee' });
  const wsId = created.body.workspace.id;
  await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: member.user.id });

  const socket = connectWith(member.cookie);
  await new Promise((resolve) => socket.on('connect', resolve));

  // Start listening before the request so the event can't slip past.
  const heard = new Promise((resolve) => socket.on('member:updated', resolve));
  await owner.agent.patch(`/api/workspaces/${wsId}/members/${member.user.id}`).send({ role: 'owner' });

  const payload = await heard;
  expect(payload.workspaceId).toBe(wsId);
  expect(payload.member).toMatchObject({ id: member.user.id, role: 'owner' });
  socket.close();
});
