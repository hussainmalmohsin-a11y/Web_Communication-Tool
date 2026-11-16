const request = require('supertest');
const { createApp } = require('../src/app');
const { pool, resetDb, makeUser } = require('./helpers/db');

const app = createApp();

beforeEach(resetDb);
afterAll(() => pool.end());

async function loggedIn(overrides) {
  const user = await makeUser(overrides);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: user.email, password: user.password });
  return { user, agent };
}

// Three people. Most tests only need two of them.
async function people() {
  const ana = await loggedIn({ email: 'ana@example.edu', fullName: 'Ana Lopez' });
  const ben = await loggedIn({ email: 'ben@example.edu', fullName: 'Ben Kim' });
  const cal = await loggedIn({ email: 'cal@example.edu', fullName: 'Cal Reyes' });
  return { ana, ben, cal };
}

async function directBetween(a, b) {
  const res = await a.agent.post('/api/conversations').send({ type: 'direct', userId: b.user.id });
  return res.body.conversation.id;
}

// Puts many messages in at once, one second apart, oldest first.
// "msg 1" is the oldest and "msg N" the newest.
async function bulkMessages(conversationId, senderId, count) {
  await pool.query(
    `INSERT INTO messages (conversation_id, sender_id, body, created_at)
     SELECT $1, $2, 'msg ' || g, now() - ($3 - g) * interval '1 second'
       FROM generate_series(1, $3) g`,
    [conversationId, senderId, count],
  );
}

describe('POST /api/conversations (direct)', () => {
  test('starts a direct conversation with another user', async () => {
    const { ana, ben } = await people();
    const res = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });

    expect(res.status).toBe(201);
    expect(res.body.conversation.type).toBe('direct');
    expect(res.body.conversation.members.map((m) => m.full_name)).toEqual(['Ana Lopez', 'Ben Kim']);
  });

  test('reopens the existing one instead of making a second, from either side', async () => {
    const { ana, ben } = await people();
    const first = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
    const again = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
    const fromBen = await ben.agent.post('/api/conversations').send({ type: 'direct', userId: ana.user.id });

    expect(again.status).toBe(200);
    expect(fromBen.status).toBe(200);
    expect(again.body.conversation.id).toBe(first.body.conversation.id);
    expect(fromBen.body.conversation.id).toBe(first.body.conversation.id);
  });

  test('two people starting a chat with each other at once get one conversation', async () => {
    const { ana, ben } = await people();
    await Promise.all([
      ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id }),
      ben.agent.post('/api/conversations').send({ type: 'direct', userId: ana.user.id }),
    ]);

    const { rows } = await pool.query("SELECT count(*)::int AS n FROM conversations WHERE type = 'direct'");
    expect(rows[0].n).toBe(1);
  });

  test('cannot start one with yourself', async () => {
    const { ana } = await people();
    const res = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ana.user.id });
    expect(res.status).toBe(400);
    expect(res.body.fields.userId).toBeDefined();
  });

  test('cannot start one with a missing or deactivated user', async () => {
    const { ana, ben } = await people();
    await pool.query("UPDATE users SET status = 'deactivated' WHERE id = $1", [ben.user.id]);

    const ghost = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: 9999 });
    const gone = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
    expect(ghost.status).toBe(404);
    expect(gone.status).toBe(404);
  });

  test('rejects an unknown type, including workspace', async () => {
    const { ana } = await people();
    const res = await ana.agent.post('/api/conversations').send({ type: 'workspace' });
    expect(res.status).toBe(400);
    expect(res.body.fields.type).toBeDefined();
  });

  test('needs a login', async () => {
    const res = await request(app).post('/api/conversations').send({ type: 'direct', userId: 1 });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/conversations (group)', () => {
  test('creates a group with the creator included', async () => {
    const { ana, ben, cal } = await people();
    const res = await ana.agent
      .post('/api/conversations')
      .send({ type: 'group', userIds: [ben.user.id, cal.user.id], title: '  Hiring panel  ' });

    expect(res.status).toBe(201);
    expect(res.body.conversation.title).toBe('Hiring panel');
    expect(res.body.conversation.members).toHaveLength(3);
  });

  test('needs at least two other people (duplicates and yourself do not count)', async () => {
    const { ana, ben } = await people();
    const res = await ana.agent
      .post('/api/conversations')
      .send({ type: 'group', userIds: [ben.user.id, ben.user.id, ana.user.id] });
    expect(res.status).toBe(400);
    expect(res.body.fields.userIds).toMatch(/two other/);
  });

  test('allows 25 people in total but not 26 (FR-MSG-02)', async () => {
    const { ana } = await people();
    const ids = [];
    for (let i = 0; i < 25; i += 1) {
      const u = await makeUser({ email: `person${i}@example.edu` });
      ids.push(u.id);
    }

    const ok = await ana.agent.post('/api/conversations').send({ type: 'group', userIds: ids.slice(0, 24) });
    const tooMany = await ana.agent.post('/api/conversations').send({ type: 'group', userIds: ids });
    expect(ok.status).toBe(201);
    expect(tooMany.status).toBe(400);
  });

  test('rejects junk ids and unknown people', async () => {
    const { ana, ben } = await people();
    const junk = await ana.agent.post('/api/conversations').send({ type: 'group', userIds: [ben.user.id, 'x'] });
    const unknown = await ana.agent.post('/api/conversations').send({ type: 'group', userIds: [ben.user.id, 9999] });
    expect(junk.status).toBe(400);
    expect(unknown.status).toBe(404);
  });
});

describe('GET /api/conversations', () => {
  test('lists only my conversations, latest activity first', async () => {
    const { ana, ben, cal } = await people();
    const withBen = await directBetween(ana, ben);
    const withCal = await directBetween(ana, cal);
    await ana.agent.post(`/api/conversations/${withBen}/messages`).send({ body: 'newest' });

    const mine = await ana.agent.get('/api/conversations');
    expect(mine.body.conversations.map((c) => c.id)).toEqual([withBen, withCal]);
    expect(mine.body.conversations[0].last_message_body).toBe('newest');

    const cals = await cal.agent.get('/api/conversations');
    expect(cals.body.conversations.map((c) => c.id)).toEqual([withCal]);
  });

  test('counts unread messages from other people only (FR-MSG-06)', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);
    await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'one' });
    await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'two' });

    const bens = await ben.agent.get('/api/conversations');
    const anas = await ana.agent.get('/api/conversations');
    expect(bens.body.conversations[0].unread_count).toBe(2);
    expect(anas.body.conversations[0].unread_count).toBe(0);
  });

  test('replying marks the conversation read for the sender', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);
    await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'hi' });
    await ben.agent.post(`/api/conversations/${id}/messages`).send({ body: 'hello back' });

    const bens = await ben.agent.get('/api/conversations');
    expect(bens.body.conversations[0].unread_count).toBe(0);
  });

  test('workspace members see the workspace channel', async () => {
    const { ana, ben } = await people();
    const ws = await ana.agent.post('/api/workspaces').send({ name: 'Physics Department', type: 'department' });
    await ana.agent.post(`/api/workspaces/${ws.body.workspace.id}/members`).send({ userId: ben.user.id });

    const res = await ben.agent.get('/api/conversations');
    expect(res.body.conversations).toHaveLength(1);
    expect(res.body.conversations[0]).toMatchObject({
      id: ws.body.workspace.channel_id,
      type: 'workspace',
      title: 'Physics Department',
      members: null,
    });
  });
});

describe('POST /api/conversations/:id/messages', () => {
  test('a participant sends a message', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);
    const res = await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: '  Meeting at 3?  ' });

    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({
      conversation_id: id,
      sender_id: ana.user.id,
      sender_name: 'Ana Lopez',
      body: 'Meeting at 3?',
    });
  });

  test('an outsider gets 404 for sending and reading (AC-05)', async () => {
    const { ana, ben, cal } = await people();
    const id = await directBetween(ana, ben);

    const send = await cal.agent.post(`/api/conversations/${id}/messages`).send({ body: 'sneaky' });
    const read = await cal.agent.get(`/api/conversations/${id}/messages`);
    const missing = await cal.agent.get('/api/conversations/9999/messages');
    expect(send.status).toBe(404);
    expect(read.status).toBe(404);
    expect(missing.status).toBe(404);
  });

  test('admins cannot read private messages either', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);
    const admin = await loggedIn({ email: 'admin@example.edu', systemRole: 'admin' });

    const res = await admin.agent.get(`/api/conversations/${id}/messages`);
    expect(res.status).toBe(404);
  });

  test('rejects an empty or too long message', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);

    const empty = await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: '   ' });
    const long = await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'x'.repeat(4001) });
    const max = await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'x'.repeat(4000) });
    expect(empty.status).toBe(400);
    expect(long.status).toBe(400);
    expect(long.body.fields.body).toMatch(/4000/);
    expect(max.status).toBe(201);
  });

  test('the chat of an archived workspace is read-only', async () => {
    const { ana } = await people();
    const ws = await ana.agent.post('/api/workspaces').send({ name: 'Old Committee', type: 'committee' });
    const channel = ws.body.workspace.channel_id;
    await ana.agent.post(`/api/conversations/${channel}/messages`).send({ body: 'before' });
    await ana.agent.patch(`/api/workspaces/${ws.body.workspace.id}`).send({ archived: true });

    const send = await ana.agent.post(`/api/conversations/${channel}/messages`).send({ body: 'after' });
    const read = await ana.agent.get(`/api/conversations/${channel}/messages`);
    expect(send.status).toBe(403);
    expect(send.body.error).toMatch(/archived/);
    expect(read.status).toBe(200);
    expect(read.body.messages).toHaveLength(1);
  });

  test('someone removed from a workspace loses its chat', async () => {
    const { ana, ben } = await people();
    const ws = await ana.agent.post('/api/workspaces').send({ name: 'Senate', type: 'committee' });
    const wsId = ws.body.workspace.id;
    await ana.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: ben.user.id });
    await ana.agent.delete(`/api/workspaces/${wsId}/members/${ben.user.id}`);

    const res = await ben.agent.get(`/api/conversations/${ws.body.workspace.channel_id}/messages`);
    expect(res.status).toBe(404);
  });
});

describe('GET /api/conversations/:id/messages', () => {
  test('returns pages of 50, newest first, and pages back with before (FR-MSG-04)', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);
    await bulkMessages(id, ana.user.id, 120);

    const first = await ana.agent.get(`/api/conversations/${id}/messages`);
    expect(first.body.messages).toHaveLength(50);
    expect(first.body.messages[0].body).toBe('msg 120');
    expect(first.body.messages[49].body).toBe('msg 71');
    expect(first.body.hasMore).toBe(true);

    const oldestShown = first.body.messages[49].id;
    const second = await ana.agent.get(`/api/conversations/${id}/messages?before=${oldestShown}`);
    expect(second.body.messages[0].body).toBe('msg 70');

    const lastId = second.body.messages[49].id;
    const third = await ana.agent.get(`/api/conversations/${id}/messages?before=${lastId}`);
    expect(third.body.messages).toHaveLength(20);
    expect(third.body.messages[19].body).toBe('msg 1');
    expect(third.body.hasMore).toBe(false);
  });

  test('after returns only newer messages, for catching up after a reconnect (FR-MSG-09)', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);
    await bulkMessages(id, ana.user.id, 5);

    const all = await ben.agent.get(`/api/conversations/${id}/messages`);
    const thirdId = all.body.messages.find((m) => m.body === 'msg 3').id;

    const res = await ben.agent.get(`/api/conversations/${id}/messages?after=${thirdId}`);
    expect(res.body.messages.map((m) => m.body)).toEqual(['msg 5', 'msg 4']);
    expect(res.body.hasMore).toBe(false);
  });

  test('a deleted message keeps its place but loses its text', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);
    const sent = await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'oops' });
    await pool.query('UPDATE messages SET deleted_at = now() WHERE id = $1', [sent.body.message.id]);

    const res = await ben.agent.get(`/api/conversations/${id}/messages`);
    expect(res.body.messages[0].body).toBeNull();
    expect(res.body.messages[0].deleted_at).not.toBeNull();
  });

  test('rejects a bad cursor, or before and after together', async () => {
    const { ana, ben } = await people();
    const id = await directBetween(ana, ben);

    const junk = await ana.agent.get(`/api/conversations/${id}/messages?before=abc`);
    const both = await ana.agent.get(`/api/conversations/${id}/messages?before=1&after=2`);
    expect(junk.status).toBe(400);
    expect(both.status).toBe(400);
  });
});
