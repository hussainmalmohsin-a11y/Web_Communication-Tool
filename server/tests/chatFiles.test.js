const fs = require('fs');
const request = require('supertest');
const config = require('../src/config');
const { createApp } = require('../src/app');
const { pool, resetDb, makeUser } = require('./helpers/db');

// FR-FIL-01: files attached to messages in a workspace chat.

const app = createApp();

beforeEach(async () => {
  await resetDb();
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
});
afterAll(async () => {
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
  await pool.end();
});

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 0x20)]);

async function loggedIn(overrides) {
  const user = await makeUser(overrides);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: user.email, password: user.password });
  return { user, agent };
}

async function setup() {
  const ana = await loggedIn({ email: 'ana@example.edu', fullName: 'Ana Lopez' });
  const ben = await loggedIn({ email: 'ben@example.edu', fullName: 'Ben Kim' });
  const ws = await ana.agent.post('/api/workspaces').send({ name: 'Senate', type: 'committee' });
  const { id: wsId, channel_id: channel } = ws.body.workspace;
  await ana.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: ben.user.id });
  return { ana, ben, wsId, channel };
}

async function uploadPdf(who, wsId, name = 'minutes.pdf', fields = {}) {
  const req = who.agent.post(`/api/workspaces/${wsId}/files`);
  Object.entries(fields).forEach(([k, v]) => req.field(k, String(v)));
  const res = await req.attach('file', PDF, name);
  return res.body.file;
}

const send = (who, conversationId, body) =>
  who.agent.post(`/api/conversations/${conversationId}/messages`).send(body);

test('a file sent in the workspace chat comes back with the message and in history', async () => {
  const { ana, ben, wsId, channel } = await setup();
  const file = await uploadPdf(ana, wsId);

  const res = await send(ana, channel, { body: 'Minutes attached', attachmentIds: [file.id] });
  expect(res.status).toBe(201);
  expect(res.body.message.attachments).toEqual([
    { id: file.id, filename: 'minutes.pdf', mime_type: 'application/pdf', size_bytes: PDF.length },
  ]);

  const history = await ben.agent.get(`/api/conversations/${channel}/messages`);
  expect(history.body.messages[0].attachments).toHaveLength(1);

  // It's still a workspace file, so it shows in the Files tab, marked as shared in chat.
  const filesTab = await ben.agent.get(`/api/workspaces/${wsId}/files`);
  expect(filesTab.body.files[0].message_id).toBe(res.body.message.id);
  // And other members can download it.
  expect((await ben.agent.get(`/api/files/${file.id}`)).status).toBe(200);
});

test('a message can be just a file, but not empty', async () => {
  const { ana, wsId, channel } = await setup();
  const file = await uploadPdf(ana, wsId);

  const fileOnly = await send(ana, channel, { body: '', attachmentIds: [file.id] });
  const nothing = await send(ana, channel, { body: '  ', attachmentIds: [] });
  expect(fileOnly.status).toBe(201);
  expect(fileOnly.body.message.body).toBe('');
  expect(nothing.status).toBe(400);
});

test('files cannot go in direct or group chats', async () => {
  const { ana, ben, wsId } = await setup();
  const file = await uploadPdf(ana, wsId);
  const dm = await ana.agent.post('/api/conversations').send({ type: 'direct', userId: ben.user.id });

  const res = await send(ana, dm.body.conversation.id, { body: 'hi', attachmentIds: [file.id] });
  expect(res.status).toBe(400);
  expect(res.body.error).toMatch(/workspace chats/);
});

test("you can't attach someone else's file, a task's file, or one already sent", async () => {
  const { ana, ben, wsId, channel } = await setup();
  const bens = await uploadPdf(ben, wsId, 'bens.pdf');
  const task = (await ana.agent.post(`/api/workspaces/${wsId}/tasks`).send({ title: 'T' })).body.task;
  const onTask = await uploadPdf(ana, wsId, 'task.pdf', { taskId: task.id });
  const mine = await uploadPdf(ana, wsId, 'mine.pdf');
  await send(ana, channel, { body: 'first', attachmentIds: [mine.id] });

  for (const id of [bens.id, onTask.id, mine.id, 99999]) {
    const res = await send(ana, channel, { body: 'again', attachmentIds: [id] });
    expect(res.status).toBe(400);
  }
  // None of the failed sends left a message behind.
  const history = await ana.agent.get(`/api/conversations/${channel}/messages`);
  expect(history.body.messages.map((m) => m.body)).toEqual(['first']);
});

test("you can't attach a file from a different workspace", async () => {
  const { ana, channel } = await setup();
  const other = await ana.agent.post('/api/workspaces').send({ name: 'Library', type: 'committee' });
  const elsewhere = await uploadPdf(ana, other.body.workspace.id);

  const res = await send(ana, channel, { body: 'x', attachmentIds: [elsewhere.id] });
  expect(res.status).toBe(400);
});

test('up to 5 files per message, and the list must be valid', async () => {
  const { ana, wsId, channel } = await setup();
  const ids = [];
  for (let i = 0; i < 6; i += 1) ids.push((await uploadPdf(ana, wsId, `f${i}.pdf`)).id);

  const six = await send(ana, channel, { body: 'x', attachmentIds: ids });
  const junk = await send(ana, channel, { body: 'x', attachmentIds: 'abc' });
  const five = await send(ana, channel, { body: 'x', attachmentIds: ids.slice(0, 5) });

  expect(six.status).toBe(400);
  expect(junk.status).toBe(400);
  expect(five.status).toBe(201);
  expect(five.body.message.attachments).toHaveLength(5);
});

test('two messages racing for the same file: only one gets it', async () => {
  const { ana, wsId, channel } = await setup();
  const file = await uploadPdf(ana, wsId);

  const results = await Promise.all([
    send(ana, channel, { body: 'one', attachmentIds: [file.id] }),
    send(ana, channel, { body: 'two', attachmentIds: [file.id] }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
});
