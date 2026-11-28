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

const committee = { name: 'Curriculum Committee', type: 'committee', description: 'Course changes' };

describe('POST /api/workspaces', () => {
  test('creates the workspace with the creator as owner', async () => {
    const { agent } = await loggedIn();
    const res = await agent.post('/api/workspaces').send(committee);

    expect(res.status).toBe(201);
    expect(res.body.workspace.name).toBe('Curriculum Committee');
    expect(res.body.workspace.role).toBe('owner');
    expect(res.body.workspace.member_count).toBe(1);
  });

  test('also creates the workspace chat channel with the owner in it', async () => {
    const { user, agent } = await loggedIn();
    const res = await agent.post('/api/workspaces').send(committee);

    const { rows } = await pool.query(
      `SELECT c.id FROM conversations c
         JOIN conversation_members cm ON cm.conversation_id = c.id
        WHERE c.type = 'workspace' AND c.workspace_id = $1 AND cm.user_id = $2`,
      [res.body.workspace.id, user.id],
    );
    expect(rows).toHaveLength(1);
  });

  test('rejects a duplicate name, ignoring case', async () => {
    const { agent } = await loggedIn();
    await agent.post('/api/workspaces').send(committee);
    const res = await agent.post('/api/workspaces').send({ ...committee, name: 'curriculum COMMITTEE' });

    expect(res.status).toBe(409);
    expect(res.body.fields.name).toBeDefined();
  });

  test('reports bad fields', async () => {
    const { agent } = await loggedIn();
    const res = await agent.post('/api/workspaces').send({ name: ' ', type: 'club' });

    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields).sort()).toEqual(['name', 'type']);
  });

  test('needs a login', async () => {
    const res = await request(app).post('/api/workspaces').send(committee);
    expect(res.status).toBe(401);
  });
});

describe('GET /api/workspaces', () => {
  test('shows only the workspaces you belong to', async () => {
    const a = await loggedIn({ email: 'a@example.edu' });
    const b = await loggedIn({ email: 'b@example.edu' });
    await a.agent.post('/api/workspaces').send(committee);
    await b.agent.post('/api/workspaces').send({ name: 'Math Department', type: 'department' });

    const res = await a.agent.get('/api/workspaces');
    expect(res.body.workspaces.map((w) => w.name)).toEqual(['Curriculum Committee']);
  });

  test('admins see every workspace', async () => {
    const a = await loggedIn({ email: 'a@example.edu' });
    await a.agent.post('/api/workspaces').send(committee);
    const admin = await loggedIn({ email: 'admin@example.edu', systemRole: 'admin' });

    const res = await admin.agent.get('/api/workspaces');
    expect(res.body.workspaces).toHaveLength(1);
    expect(res.body.workspaces[0].role).toBeNull();
  });
});

describe('GET /api/workspaces/:id', () => {
  test('members get the workspace and its members', async () => {
    const { agent } = await loggedIn();
    const created = await agent.post('/api/workspaces').send(committee);
    const res = await agent.get(`/api/workspaces/${created.body.workspace.id}`);

    expect(res.status).toBe(200);
    expect(res.body.members).toHaveLength(1);
    expect(res.body.members[0].role).toBe('owner');
    expect(res.body.members[0].password_hash).toBeUndefined();
  });

  test('outsiders get 404, same as a workspace that does not exist', async () => {
    const a = await loggedIn({ email: 'a@example.edu' });
    const b = await loggedIn({ email: 'b@example.edu' });
    const created = await a.agent.post('/api/workspaces').send(committee);

    const hidden = await b.agent.get(`/api/workspaces/${created.body.workspace.id}`);
    const missing = await b.agent.get('/api/workspaces/99999');
    const junk = await b.agent.get('/api/workspaces/abc');
    const tooBig = await b.agent.get('/api/workspaces/99999999999999999999');

    expect(hidden.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(junk.status).toBe(404);
    expect(tooBig.status).toBe(404);
  });
});

describe('request bodies that cannot be read', () => {
  test('broken JSON gets a plain message, not the parser error', async () => {
    const { agent } = await loggedIn();
    const res = await agent
      .post('/api/workspaces')
      .set('Content-Type', 'application/json')
      .send('{"name": ');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The request could not be read. Reload the page and try again.');
  });

  test('a body over the size limit gets a plain message', async () => {
    const { agent } = await loggedIn();
    const res = await agent.post('/api/workspaces').send({ ...committee, description: 'x'.repeat(200 * 1024) });

    expect(res.status).toBe(413);
    expect(res.body.error).toBe('That is too large to send.');
  });
});

describe('PATCH /api/workspaces/:id', () => {
  // An owner with a workspace, plus a second user added as a regular member.
  async function setup() {
    const owner = await loggedIn({ email: 'owner@example.edu' });
    const member = await loggedIn({ email: 'member@example.edu' });
    const created = await owner.agent.post('/api/workspaces').send(committee);
    const wsId = created.body.workspace.id;
    await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: member.user.id });
    return { owner, member, wsId };
  }

  test('the owner renames the workspace and edits the description', async () => {
    const { owner, wsId } = await setup();
    const res = await owner.agent
      .patch(`/api/workspaces/${wsId}`)
      .send({ name: '  Graduate Curriculum  ', description: 'New courses only' });

    expect(res.status).toBe(200);
    expect(res.body.workspace).toMatchObject({
      name: 'Graduate Curriculum',
      description: 'New courses only',
      type: 'committee',
      role: 'owner',
    });
  });

  test('renaming also renames the workspace chat channel', async () => {
    const { owner, wsId } = await setup();
    await owner.agent.patch(`/api/workspaces/${wsId}`).send({ name: 'Graduate Curriculum' });

    const { rows } = await pool.query(
      "SELECT title FROM conversations WHERE type = 'workspace' AND workspace_id = $1",
      [wsId],
    );
    expect(rows[0].title).toBe('Graduate Curriculum');
  });

  test('an empty description is stored as null', async () => {
    const { owner, wsId } = await setup();
    const res = await owner.agent.patch(`/api/workspaces/${wsId}`).send({ description: '   ' });
    expect(res.status).toBe(200);
    expect(res.body.workspace.description).toBeNull();
  });

  test('the owner archives and then unarchives', async () => {
    const { owner, wsId } = await setup();

    const archived = await owner.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });
    expect(archived.status).toBe(200);
    expect(archived.body.workspace.archived).toBe(true);

    const restored = await owner.agent.patch(`/api/workspaces/${wsId}`).send({ archived: false });
    expect(restored.status).toBe(200);
    expect(restored.body.workspace.archived).toBe(false);
  });

  test('an archived workspace cannot be renamed until it is unarchived', async () => {
    const { owner, wsId } = await setup();
    await owner.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });

    const res = await owner.agent.patch(`/api/workspaces/${wsId}`).send({ name: 'Something Else' });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/archived/);
  });

  test('a regular member cannot rename or archive', async () => {
    const { member, wsId } = await setup();
    const rename = await member.agent.patch(`/api/workspaces/${wsId}`).send({ name: 'Mine Now' });
    const archive = await member.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });

    expect(rename.status).toBe(403);
    expect(archive.status).toBe(403);
  });

  test('an outsider gets 404', async () => {
    const { wsId } = await setup();
    const outsider = await loggedIn({ email: 'outsider@example.edu' });
    const res = await outsider.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });
    expect(res.status).toBe(404);
  });

  test('an admin can archive any workspace', async () => {
    const { wsId } = await setup();
    const admin = await loggedIn({ email: 'admin@example.edu', systemRole: 'admin' });
    const res = await admin.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });

    expect(res.status).toBe(200);
    expect(res.body.workspace.role).toBeNull();
  });

  test('rejects a name that another workspace already uses', async () => {
    const { owner, wsId } = await setup();
    await owner.agent.post('/api/workspaces').send({ name: 'Math Department', type: 'department' });

    const res = await owner.agent.patch(`/api/workspaces/${wsId}`).send({ name: 'math department' });
    expect(res.status).toBe(409);
    expect(res.body.fields.name).toBeDefined();
  });

  test('reports bad fields', async () => {
    const { owner, wsId } = await setup();
    const res = await owner.agent
      .patch(`/api/workspaces/${wsId}`)
      .send({ name: '', description: 42, archived: 'yes' });

    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields).sort()).toEqual(['archived', 'description', 'name']);
  });

  test('an empty body or only unknown fields gives 400', async () => {
    const { owner, wsId } = await setup();
    const empty = await owner.agent.patch(`/api/workspaces/${wsId}`).send({});
    const typeOnly = await owner.agent.patch(`/api/workspaces/${wsId}`).send({ type: 'department' });

    expect(empty.status).toBe(400);
    expect(typeOnly.status).toBe(400);
  });
});
