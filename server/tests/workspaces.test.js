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

    expect(hidden.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(junk.status).toBe(404);
  });
});
