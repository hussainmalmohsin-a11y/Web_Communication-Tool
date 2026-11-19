const fs = require('fs');
const request = require('supertest');
const config = require('../src/config');
const { createApp } = require('../src/app');
const { checkFile, cleanFilename } = require('../src/files/fileTypes');
const { pool, resetDb, makeUser } = require('./helpers/db');

const app = createApp();

beforeEach(async () => {
  await resetDb();
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
});
afterAll(async () => {
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
  await pool.end();
});

// Tiny but real-looking files: the right first bytes plus some filler.
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 0x20)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....word/document.xml....')]);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)]);

async function loggedIn(overrides) {
  const user = await makeUser(overrides);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: user.email, password: user.password });
  return { user, agent };
}

async function setup() {
  const owner = await loggedIn({ email: 'owner@example.edu', fullName: 'Olivia Owner' });
  const ana = await loggedIn({ email: 'ana@example.edu', fullName: 'Ana Lopez' });
  const ben = await loggedIn({ email: 'ben@example.edu', fullName: 'Ben Kim' });
  const outsider = await loggedIn({ email: 'out@example.edu' });
  const ws = await owner.agent.post('/api/workspaces').send({ name: 'Assessment', type: 'committee' });
  const wsId = ws.body.workspace.id;
  for (const p of [ana, ben]) await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: p.user.id });
  return { owner, ana, ben, outsider, wsId };
}

const upload = (who, wsId, buffer, name, fields = {}) => {
  const req = who.agent.post(`/api/workspaces/${wsId}/files`);
  Object.entries(fields).forEach(([k, v]) => req.field(k, String(v)));
  return req.attach('file', buffer, name);
};

// supertest gives binary bodies back as a Buffer only if we ask for it.
const asBuffer = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('file type checks (FR-FIL-02, section 4.6)', () => {
  test('accepts the six types when the contents match', () => {
    expect(checkFile('a.pdf', PDF).mime).toBe('application/pdf');
    expect(checkFile('a.PNG', PNG).mime).toBe('image/png');
    expect(checkFile('a.docx', DOCX).mime).toMatch(/wordprocessingml/);
  });

  test('rejects other extensions and renamed files', () => {
    expect(checkFile('setup.exe', EXE).error).toMatch(/isn't allowed/);
    expect(checkFile('notes.pdf', EXE).error).toMatch(/don't match/);
    // A DOCX renamed to .xlsx is a ZIP but has no xl/ folder.
    expect(checkFile('sheet.xlsx', DOCX).error).toMatch(/don't match/);
  });

  test('cleans file names', () => {
    expect(cleanFilename('../../etc/passwd')).toBe('passwd');
    expect(cleanFilename('bad\nname.pdf')).toBe('badname.pdf');
    expect(cleanFilename('')).toBe('file');
    expect(cleanFilename(`${'a'.repeat(300)}.pdf`)).toHaveLength(200);
  });
});

describe('POST /api/workspaces/:id/files', () => {
  test('a member uploads a file and it shows in the list (FR-FIL-01, 05)', async () => {
    const { ana, wsId } = await setup();
    const res = await upload(ana, wsId, PDF, 'Rubric draft.pdf');

    expect(res.status).toBe(201);
    expect(res.body.file).toMatchObject({
      filename: 'Rubric draft.pdf',
      mime_type: 'application/pdf',
      size_bytes: PDF.length,
      uploader_name: 'Ana Lopez',
      task_id: null,
    });
    expect(res.body.file.storage_key).toBeUndefined();

    const list = await ana.agent.get(`/api/workspaces/${wsId}/files`);
    expect(list.body.files.map((f) => f.filename)).toEqual(['Rubric draft.pdf']);
  });

  test('rejects a 15 MB file and an .exe with clear messages (AC-07)', async () => {
    const { ana, wsId } = await setup();
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(15 * 1024 * 1024)]);

    const tooBig = await upload(ana, wsId, big, 'huge.pdf');
    const exe = await upload(ana, wsId, EXE, 'setup.exe');
    const renamed = await upload(ana, wsId, EXE, 'notes.pdf');

    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error).toMatch(/10 MB/);
    expect(exe.status).toBe(400);
    expect(exe.body.error).toMatch(/PDF, DOCX, XLSX, PPTX, PNG, or JPG/);
    expect(renamed.status).toBe(400);
    expect((await ana.agent.get(`/api/workspaces/${wsId}/files`)).body.files).toHaveLength(0);
  });

  test('attaches to a task in the same workspace only', async () => {
    const { owner, ana, wsId } = await setup();
    const task = (await ana.agent.post(`/api/workspaces/${wsId}/tasks`).send({ title: 'Report' })).body.task;
    const other = await owner.agent.post('/api/workspaces').send({ name: 'Other', type: 'committee' });
    const otherTask = (await owner.agent.post(`/api/workspaces/${other.body.workspace.id}/tasks`).send({ title: 'X' })).body.task;

    const ok = await upload(ana, wsId, PNG, 'chart.png', { taskId: task.id });
    const wrong = await upload(ana, wsId, PNG, 'chart.png', { taskId: otherTask.id });
    expect(ok.status).toBe(201);
    expect(ok.body.file).toMatchObject({ task_id: task.id, task_title: 'Report' });
    expect(wrong.status).toBe(400);

    const forTask = await ana.agent.get(`/api/workspaces/${wsId}/files?taskId=${task.id}`);
    expect(forTask.body.files).toHaveLength(1);
  });

  test('outsiders and non-member admins get 404', async () => {
    const { outsider, wsId } = await setup();
    const admin = await loggedIn({ email: 'admin@example.edu', systemRole: 'admin' });
    expect((await upload(outsider, wsId, PDF, 'x.pdf')).status).toBe(404);
    expect((await outsider.agent.get(`/api/workspaces/${wsId}/files`)).status).toBe(404);
    expect((await admin.agent.get(`/api/workspaces/${wsId}/files`)).status).toBe(404);
  });

  test('an archived workspace takes no uploads', async () => {
    const { owner, ana, wsId } = await setup();
    await owner.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });
    const res = await upload(ana, wsId, PDF, 'late.pdf');
    expect(res.status).toBe(403);
  });
});

describe('GET /api/files/:id (FR-FIL-03)', () => {
  test('a member downloads the exact bytes, as an attachment', async () => {
    const { ana, ben, wsId } = await setup();
    const file = (await upload(ana, wsId, PNG, 'Chart é.png')).body.file;

    const res = await ben.agent.get(`/api/files/${file.id}`).buffer(true).parse(asBuffer);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toMatch(/^attachment/);
    expect(res.headers['cache-control']).toBe('private, no-cache');
    expect(Buffer.compare(res.body, PNG)).toBe(0);
  });

  test('a non-member cannot download, even with the id (AC-07)', async () => {
    const { ana, outsider, wsId } = await setup();
    const file = (await upload(ana, wsId, PDF, 'secret.pdf')).body.file;
    expect((await outsider.agent.get(`/api/files/${file.id}`)).status).toBe(404);
  });

  test('someone removed from the workspace loses access', async () => {
    const { owner, ana, ben, wsId } = await setup();
    const file = (await upload(ana, wsId, PDF, 'a.pdf')).body.file;
    await owner.agent.delete(`/api/workspaces/${wsId}/members/${ben.user.id}`);
    expect((await ben.agent.get(`/api/files/${file.id}`)).status).toBe(404);
  });
});

describe('DELETE /api/files/:id (FR-FIL-04)', () => {
  test('the uploader or an owner can delete, another member cannot', async () => {
    const { owner, ana, ben, wsId } = await setup();
    const one = (await upload(ana, wsId, PDF, 'one.pdf')).body.file;
    const two = (await upload(ana, wsId, PDF, 'two.pdf')).body.file;

    expect((await ben.agent.delete(`/api/files/${one.id}`)).status).toBe(403);
    expect((await ana.agent.delete(`/api/files/${one.id}`)).status).toBe(204);
    expect((await owner.agent.delete(`/api/files/${two.id}`)).status).toBe(204);

    expect((await ana.agent.get(`/api/files/${one.id}`)).status).toBe(404);
    // Removed from disk too.
    expect(fs.readdirSync(config.uploadDir)).toHaveLength(0);
  });
});
