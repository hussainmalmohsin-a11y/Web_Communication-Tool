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

// ---- messaging ----

// Connects a socket for someone who already logged in and waits until it's ready.
async function online(person) {
  const socket = connectWith(person.cookie);
  await new Promise((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  return socket;
}

// Resolves with the next event's payload, or fails if it doesn't come in time.
// 1 second matches NFR-PERF-02 and AC-04.
function nextEvent(socket, event, ms = 1000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

// Resolves true if the event does NOT arrive in the window. Used to prove
// someone is left out. A short wait is enough, since delivery is local.
function silence(socket, event, ms = 300) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), ms);
    socket.once(event, () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

// emitWithAck sends an event and waits for the server's reply.
const send = (socket, conversationId, body) =>
  socket.emitWithAck('message:send', { conversationId, body });

async function threeOnline() {
  const ana = await loginOnServer({ email: 'ana@example.edu', fullName: 'Ana Lopez' });
  const ben = await loginOnServer({ email: 'ben@example.edu', fullName: 'Ben Kim' });
  const cal = await loginOnServer({ email: 'cal@example.edu', fullName: 'Cal Reyes' });
  return { ana, ben, cal };
}

test('a message reaches the other person within 1 second, and outsiders hear nothing (AC-04)', async () => {
  const { ana, ben, cal } = await threeOnline();
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
  const id = conv.body.conversation.id;

  const [anaSocket, benSocket, calSocket] = await Promise.all([online(ana), online(ben), online(cal)]);
  const benHears = nextEvent(benSocket, 'message:new');
  const calHears = silence(calSocket, 'message:new');

  const reply = await send(anaSocket, id, 'Are you free at 3?');
  expect(reply.message.body).toBe('Are you free at 3?');

  const received = await benHears;
  expect(received).toMatchObject({ id: reply.message.id, sender_name: 'Ana Lopez' });
  expect(await calHears).toBe(true);

  // Stored before it was broadcast, so it's in history too.
  const history = await ben.agent.get(`/api/conversations/${id}/messages`);
  expect(history.body.messages[0].id).toBe(reply.message.id);

  [anaSocket, benSocket, calSocket].forEach((s) => s.close());
});

test('a file sent over the socket arrives with the live message', async () => {
  const { ana, ben } = await threeOnline();
  const ws = await ana.agent.post('/api/workspaces').send({ name: 'Grants', type: 'committee' });
  const { id: wsId, channel_id: channel } = ws.body.workspace;
  await ana.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: ben.user.id });
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(50, 0x20)]);
  const file = (await ana.agent.post(`/api/workspaces/${wsId}/files`).attach('file', pdf, 'budget.pdf')).body.file;

  const [anaSocket, benSocket] = await Promise.all([online(ana), online(ben)]);
  const benHears = nextEvent(benSocket, 'message:new');
  const reply = await anaSocket.emitWithAck('message:send', {
    conversationId: channel,
    body: 'Budget draft',
    attachmentIds: [file.id],
  });

  expect(reply.message.attachments[0].filename).toBe('budget.pdf');
  expect((await benHears).attachments[0].id).toBe(file.id);
  [anaSocket, benSocket].forEach((s) => s.close());
});

test('an edit reaches the other person live as message:updated', async () => {
  const { ana, ben } = await threeOnline();
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
  const id = conv.body.conversation.id;
  const sent = await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'typo heer' });

  const benSocket = await online(ben);
  const benHears = nextEvent(benSocket, 'message:updated');
  await ana.agent.patch(`/api/messages/${sent.body.message.id}`).send({ body: 'typo here' });

  expect((await benHears).body).toBe('typo here');
  benSocket.close();
});

test('a brand new conversation reaches people who are already online', async () => {
  const { ana, ben } = await threeOnline();
  const [anaSocket, benSocket] = await Promise.all([online(ana), online(ben)]);

  // The conversation is created after both sockets connected.
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
  const benHears = nextEvent(benSocket, 'message:new');
  await send(anaSocket, conv.body.conversation.id, 'first message');

  expect((await benHears).body).toBe('first message');
  [anaSocket, benSocket].forEach((s) => s.close());
});

test('message:send to a conversation you are not in gets 404', async () => {
  const { ana, ben, cal } = await threeOnline();
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });

  const calSocket = await online(cal);
  const reply = await send(calSocket, conv.body.conversation.id, 'let me in');
  expect(reply.status).toBe(404);
  calSocket.close();
});

test('message:send rejects an empty message with a clear error', async () => {
  const { ana, ben } = await threeOnline();
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });

  const anaSocket = await online(ana);
  const reply = await send(anaSocket, conv.body.conversation.id, '   ');
  expect(reply.status).toBe(400);
  expect(reply.fields.body).toBeDefined();
  anaSocket.close();
});

test('conversation:read clears the unread count', async () => {
  const { ana, ben } = await threeOnline();
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
  const id = conv.body.conversation.id;
  await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'ping' });

  const benSocket = await online(ben);
  const before = await ben.agent.get('/api/conversations');
  const reply = await benSocket.emitWithAck('conversation:read', { conversationId: id });
  const after = await ben.agent.get('/api/conversations');

  expect(before.body.conversations[0].unread_count).toBe(1);
  expect(reply.ok).toBe(true);
  expect(after.body.conversations[0].unread_count).toBe(0);
  benSocket.close();
});

test('typing:start reaches the others but not the typist', async () => {
  const { ana, ben } = await threeOnline();
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
  const id = conv.body.conversation.id;

  const [anaSocket, benSocket] = await Promise.all([online(ana), online(ben)]);
  const benHears = nextEvent(benSocket, 'typing:start');
  const anaHears = silence(anaSocket, 'typing:start');
  anaSocket.emit('typing:start', { conversationId: id });

  expect(await benHears).toEqual({ conversationId: id, userId: ana.user.id });
  expect(await anaHears).toBe(true);
  [anaSocket, benSocket].forEach((s) => s.close());
});

test('a new task shows up live for other members (FR-TSK-05)', async () => {
  const { ana, ben } = await threeOnline();
  const ws = await ana.agent.post('/api/workspaces').send({ name: 'Assessment', type: 'committee' });
  const wsId = ws.body.workspace.id;
  await ana.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: ben.user.id });

  const benSocket = await online(ben);
  const benHears = nextEvent(benSocket, 'task:created');
  await ana.agent.post(`/api/workspaces/${wsId}/tasks`).send({ title: 'Rubric draft' });

  const event = await benHears;
  expect(event.workspaceId).toBe(wsId);
  expect(event.task.title).toBe('Rubric draft');
  benSocket.close();
});

test('deactivating someone closes their live connection and they cannot reconnect', async () => {
  const admin = await loginOnServer({ email: 'admin@example.edu', systemRole: 'admin' });
  const sam = await loginOnServer({ email: 'sam@example.edu' });
  const samSocket = await online(sam);

  const dropped = nextEvent(samSocket, 'disconnect');
  await admin.agent.patch(`/api/users/${sam.user.id}`).send({ status: 'deactivated' });
  await dropped;

  // The old cookie no longer opens a socket.
  const retry = connectWith(sam.cookie);
  const err = await new Promise((resolve) => retry.on('connect_error', resolve));
  expect(err.message).toBe('unauthorized');
  retry.close();
});

test('workspace chat follows membership while people are online', async () => {
  const { ana, ben } = await threeOnline();
  const [anaSocket, benSocket] = await Promise.all([online(ana), online(ben)]);
  const ws = await ana.agent.post('/api/workspaces').send({ name: 'Faculty Senate', type: 'committee' });
  const { id: wsId, channel_id: channel } = ws.body.workspace;

  // Added while online: Ben starts getting the channel without reconnecting.
  await ana.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: ben.user.id });
  const benHears = nextEvent(benSocket, 'message:new');
  await send(anaSocket, channel, 'Welcome, Ben');
  expect((await benHears).body).toBe('Welcome, Ben');

  // Removed while online: Ben stops getting it right away.
  await ana.agent.delete(`/api/workspaces/${wsId}/members/${ben.user.id}`);
  const benLeftOut = silence(benSocket, 'message:new');
  await send(anaSocket, channel, 'Ben is gone');
  expect(await benLeftOut).toBe(true);

  [anaSocket, benSocket].forEach((s) => s.close());
});
