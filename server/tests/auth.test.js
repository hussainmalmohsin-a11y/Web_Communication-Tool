const request = require('supertest');
const { createApp } = require('../src/app');
const { pool, resetDb, makeUser } = require('./helpers/db');

const app = createApp();

beforeEach(resetDb);
afterAll(() => pool.end());

describe('POST /api/auth/login', () => {
  test('logs in with the right password and sets a session cookie', async () => {
    const user = await makeUser();
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: user.password });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.headers['set-cookie'][0]).toMatch(/fp\.sid=.*HttpOnly/);
  });

  test('email match is case-insensitive', async () => {
    const user = await makeUser();
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email.toUpperCase(), password: user.password });
    expect(res.status).toBe(200);
  });

  test('wrong password and unknown email give the same answer', async () => {
    const user = await makeUser();
    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'not-the-password' });
    const unknown = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.edu', password: 'whatever-123' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  test('locks the account after 5 failures, even with the right password', async () => {
    const user = await makeUser();
    for (let i = 0; i < 5; i += 1) {
      await request(app).post('/api/auth/login').send({ email: user.email, password: 'wrong-guess' });
    }
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: user.password });

    expect(res.status).toBe(423);
  });

  test('deactivated users cannot log in', async () => {
    const user = await makeUser();
    await pool.query("UPDATE users SET status = 'deactivated' WHERE id = $1", [user.id]);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: user.password });
    expect(res.status).toBe(401);
  });

  test('rejects a request with missing fields', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'a@b.edu' });
    expect(res.status).toBe(400);
  });

  test('stores passwords as bcrypt hashes', async () => {
    const user = await makeUser();
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
    expect(rows[0].password_hash).not.toContain(user.password);
  });
});

describe('session', () => {
  test('/me needs a login', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  test('/me works after login and stops working after logout', async () => {
    const user = await makeUser();
    const agent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: user.password });
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(user.id);

    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(204);

    const after = await agent.get('/api/auth/me');
    expect(after.status).toBe(401);
  });
});

test('unknown API routes return JSON 404', async () => {
  const res = await request(app).get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body.error).toBeDefined();
});
