const request = require('supertest');
const { createApp } = require('../src/app');
const config = require('../src/config');
const { pool, resetDb, makeUser } = require('./helpers/db');

const app = createApp();

const valid = {
  fullName: 'Dana Morgan',
  email: 'dana.morgan@example.edu',
  department: 'Engineering',
  password: 'a-long-enough-password',
};

beforeEach(resetDb);
afterAll(() => pool.end());

describe('POST /api/auth/signup', () => {
  test('creates the account and logs the user in', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/signup').send(valid);

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe(valid.email);
    expect(res.body.user.system_role).toBe('standard');
    expect(res.body.user.password_hash).toBeUndefined();

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.full_name).toBe('Dana Morgan');
  });

  test('the new account can log in afterwards', async () => {
    await request(app).post('/api/auth/signup').send(valid);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: valid.email, password: valid.password });
    expect(res.status).toBe(200);
  });

  test('cannot make yourself an admin by adding fields', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ ...valid, system_role: 'admin', systemRole: 'admin' });

    expect(res.status).toBe(201);
    expect(res.body.user.system_role).toBe('standard');
  });

  test('rejects an email that is already registered, ignoring case', async () => {
    await makeUser({ email: 'dana.morgan@example.edu' });
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ ...valid, email: 'DANA.Morgan@Example.edu' });

    expect(res.status).toBe(409);
    expect(res.body.fields.email).toBeDefined();
  });

  test('reports every bad field at once', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ fullName: '  ', email: 'not-an-email', password: 'short' });

    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields).sort()).toEqual(['email', 'fullName', 'password']);
  });

  test('rejects passwords bcrypt would silently cut short', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ ...valid, password: 'x'.repeat(73) });
    expect(res.status).toBe(400);
    expect(res.body.fields.password).toMatch(/too long/);
  });

  test('trims spaces and treats a blank department as empty', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ ...valid, fullName: '  Dana Morgan  ', email: ' dana.morgan@example.edu ', department: '   ' });

    expect(res.status).toBe(201);
    expect(res.body.user.full_name).toBe('Dana Morgan');
    expect(res.body.user.email).toBe('dana.morgan@example.edu');
    expect(res.body.user.department).toBeNull();
  });

  describe('with an email domain lock', () => {
    beforeAll(() => {
      config.allowedEmailDomains = ['example.edu'];
    });
    afterAll(() => {
      config.allowedEmailDomains = [];
    });

    test('allows the listed domain', async () => {
      const res = await request(app).post('/api/auth/signup').send(valid);
      expect(res.status).toBe(201);
    });

    test('blocks other domains', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send({ ...valid, email: 'someone@gmail.com' });
      expect(res.status).toBe(400);
      expect(res.body.fields.email).toMatch(/@example\.edu/);
    });

    test('a look-alike domain does not slip through', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send({ ...valid, email: 'someone@notexample.edu' });
      expect(res.status).toBe(400);
    });
  });
});
