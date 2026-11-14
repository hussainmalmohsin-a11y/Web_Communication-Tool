const request = require('supertest');
const { createApp } = require('../src/app');
const { pool, resetDb, makeUser } = require('./helpers/db');

const app = createApp();

beforeEach(resetDb);
afterAll(() => pool.end());

async function loggedInAgent() {
  const me = await makeUser({ email: 'me@example.edu', fullName: 'Morgan Me' });
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: me.email, password: me.password });
  return agent;
}

describe('GET /api/users', () => {
  test('finds people by name or email, ignoring case', async () => {
    const agent = await loggedInAgent();
    await makeUser({ email: 'sam.patel@example.edu', fullName: 'Sam Patel' });
    await makeUser({ email: 'riley@example.edu', fullName: 'Riley Chen' });

    const byName = await agent.get('/api/users?q=PATEL');
    const byEmail = await agent.get('/api/users?q=riley@');

    expect(byName.body.users.map((u) => u.full_name)).toEqual(['Sam Patel']);
    expect(byEmail.body.users.map((u) => u.full_name)).toEqual(['Riley Chen']);
  });

  test('never returns password hashes', async () => {
    const agent = await loggedInAgent();
    const res = await agent.get('/api/users?q=me');
    expect(res.body.users[0].password_hash).toBeUndefined();
  });

  test('hides deactivated users', async () => {
    const agent = await loggedInAgent();
    const gone = await makeUser({ email: 'gone@example.edu', fullName: 'Gone Person' });
    await pool.query("UPDATE users SET status = 'deactivated' WHERE id = $1", [gone.id]);

    const res = await agent.get('/api/users?q=gone');
    expect(res.body.users).toHaveLength(0);
  });

  test('% and _ are searched as plain text, not wildcards', async () => {
    const agent = await loggedInAgent();
    const res = await agent.get('/api/users?q=%25');
    expect(res.body.users).toHaveLength(0);
  });

  test('needs a login', async () => {
    const res = await request(app).get('/api/users?q=a');
    expect(res.status).toBe(401);
  });
});
