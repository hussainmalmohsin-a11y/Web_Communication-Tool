const request = require('supertest');
const { createApp } = require('../src/app');
const { pool, resetDb, makeUser } = require('./helpers/db');

// FR-MSG-07: edit or delete your own messages.

const app = createApp();

beforeEach(resetDb);
afterAll(() => pool.end());

async function loggedIn(overrides) {
  const user = await makeUser(overrides);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: user.email, password: user.password });
  return { user, agent };
}

async function setup() {
  const ana = await loggedIn({ email: 'ana@example.edu', fullName: 'Ana Lopez' });
  const ben = await loggedIn({ email: 'ben@example.edu', fullName: 'Ben Kim' });
  const cal = await loggedIn({ email: 'cal@example.edu' });
  const conv = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });
  const id = conv.body.conversation.id;
  const sent = await ana.agent.post(`/api/conversations/${id}/messages`).send({ body: 'Meeting at 3' });
  return { ana, ben, cal, id, message: sent.body.message };
}

test('the sender edits a message, and it is marked as edited', async () => {
  const { ana, ben, id, message } = await setup();
  const res = await ana.agent.patch(`/api/messages/${message.id}`).send({ body: '  Meeting at 4  ' });

  expect(res.status).toBe(200);
  expect(res.body.message.body).toBe('Meeting at 4');
  expect(res.body.message.edited_at).not.toBeNull();

  const history = await ben.agent.get(`/api/conversations/${id}/messages`);
  expect(history.body.messages[0].body).toBe('Meeting at 4');
});

test('the sender deletes a message: it stays in place but its text is gone', async () => {
  const { ana, ben, id, message } = await setup();
  const res = await ana.agent.delete(`/api/messages/${message.id}`);

  expect(res.status).toBe(200);
  expect(res.body.message.body).toBeNull();
  expect(res.body.message.deleted_at).not.toBeNull();

  const history = await ben.agent.get(`/api/conversations/${id}/messages`);
  expect(history.body.messages).toHaveLength(1);
  expect(history.body.messages[0].body).toBeNull();

  // Still in the database, as FR-MSG-07 requires.
  const { rows } = await pool.query('SELECT body FROM messages WHERE id = $1', [message.id]);
  expect(rows[0].body).toBe('Meeting at 3');
});

test("you can't change someone else's message, and outsiders get 404", async () => {
  const { ben, cal, message } = await setup();
  expect((await ben.agent.patch(`/api/messages/${message.id}`).send({ body: 'x' })).status).toBe(403);
  expect((await ben.agent.delete(`/api/messages/${message.id}`)).status).toBe(403);
  expect((await cal.agent.patch(`/api/messages/${message.id}`).send({ body: 'x' })).status).toBe(404);
  expect((await cal.agent.delete('/api/messages/99999')).status).toBe(404);
});

test('a deleted message cannot be edited, and an edit needs text', async () => {
  const { ana, message } = await setup();
  expect((await ana.agent.patch(`/api/messages/${message.id}`).send({ body: '  ' })).status).toBe(400);

  await ana.agent.delete(`/api/messages/${message.id}`);
  expect((await ana.agent.patch(`/api/messages/${message.id}`).send({ body: 'back' })).status).toBe(403);
});

test('messages in an archived workspace chat cannot be changed', async () => {
  const { ana } = await setup();
  const ws = await ana.agent.post('/api/workspaces').send({ name: 'Old', type: 'committee' });
  const channel = ws.body.workspace.channel_id;
  const sent = await ana.agent.post(`/api/conversations/${channel}/messages`).send({ body: 'hi' });
  await ana.agent.patch(`/api/workspaces/${ws.body.workspace.id}`).send({ archived: true });

  const res = await ana.agent.patch(`/api/messages/${sent.body.message.id}`).send({ body: 'edit' });
  expect(res.status).toBe(403);
  expect(res.body.error).toMatch(/archived/);
});
