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

const asAdmin = () => loggedIn({ email: 'admin@example.edu', fullName: 'Ada Admin', systemRole: 'admin' });
const asStandard = () => loggedIn({ email: 'sam@example.edu', fullName: 'Sam Patel' });

// Logs in with a password and returns the agent (whatever the outcome).
async function login(email, password) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  return { agent, res };
}

describe('POST /api/users (FR-USR-01)', () => {
  test('an admin creates a user and sees the temporary password once', async () => {
    const admin = await asAdmin();
    const res = await admin.agent
      .post('/api/users')
      .send({ fullName: ' Riley Chen ', email: 'riley@example.edu', department: 'Math', systemRole: 'standard' });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ full_name: 'Riley Chen', must_change_password: true, status: 'active' });
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.body.temporaryPassword).toMatch(/^[A-Za-z2-9]{12}$/);
  });

  test('a standard user cannot create users (AC-02)', async () => {
    const sam = await asStandard();
    const res = await sam.agent.post('/api/users').send({ fullName: 'X', email: 'x@example.edu' });
    expect(res.status).toBe(403);
  });

  test('rejects bad fields and a taken email', async () => {
    const admin = await asAdmin();
    const bad = await admin.agent.post('/api/users').send({ fullName: '', email: 'nope', systemRole: 'boss' });
    const taken = await admin.agent.post('/api/users').send({ fullName: 'Ada Two', email: 'ADMIN@example.edu' });

    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['email', 'fullName', 'systemRole']);
    expect(taken.status).toBe(409);
  });
});

describe('temporary passwords (FR-AUTH-08)', () => {
  async function newUserWithTemp() {
    const admin = await asAdmin();
    const res = await admin.agent.post('/api/users').send({ fullName: 'Riley Chen', email: 'riley@example.edu' });
    return { admin, temp: res.body.temporaryPassword, id: res.body.user.id };
  }

  test('logging in with it only allows changing the password', async () => {
    const { temp } = await newUserWithTemp();
    const { agent, res } = await login('riley@example.edu', temp);

    expect(res.status).toBe(200);
    expect(res.body.user.must_change_password).toBe(true);
    expect((await agent.get('/api/auth/me')).status).toBe(200);

    const blocked = await agent.get('/api/workspaces');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('password_change_required');
  });

  test('after picking a new password, everything opens up and the temp one stops working', async () => {
    const { temp } = await newUserWithTemp();
    const { agent } = await login('riley@example.edu', temp);

    const change = await agent
      .post('/api/auth/password')
      .send({ currentPassword: temp, newPassword: 'my-own-password-1' });
    expect(change.status).toBe(200);
    expect(change.body.user.must_change_password).toBe(false);
    expect((await agent.get('/api/workspaces')).status).toBe(200);

    expect((await login('riley@example.edu', temp)).res.status).toBe(401);
    expect((await login('riley@example.edu', 'my-own-password-1')).res.status).toBe(200);
  });

  test('an admin reset gives a new temporary password and ends their sessions', async () => {
    const admin = await asAdmin();
    const sam = await asStandard();

    const res = await admin.agent.post(`/api/users/${sam.user.id}/reset-password`);
    expect(res.status).toBe(200);
    expect(res.body.user.must_change_password).toBe(true);

    // Sam's existing session is gone.
    expect((await sam.agent.get('/api/auth/me')).status).toBe(401);
    expect((await login(sam.user.email, sam.user.password)).res.status).toBe(401);
    expect((await login(sam.user.email, res.body.temporaryPassword)).res.status).toBe(200);
  });

  test('only admins can reset passwords', async () => {
    const sam = await asStandard();
    const other = await makeUser({ email: 'other@example.edu' });
    const res = await sam.agent.post(`/api/users/${other.id}/reset-password`);
    expect(res.status).toBe(403);
  });
});

describe('POST /api/auth/password (FR-AUTH-07)', () => {
  test('needs the right current password and a valid, different new one', async () => {
    const sam = await asStandard();
    const wrong = await sam.agent
      .post('/api/auth/password')
      .send({ currentPassword: 'not-it-at-all', newPassword: 'another-good-one' });
    const short = await sam.agent
      .post('/api/auth/password')
      .send({ currentPassword: sam.user.password, newPassword: 'short' });
    const same = await sam.agent
      .post('/api/auth/password')
      .send({ currentPassword: sam.user.password, newPassword: sam.user.password });

    expect(wrong.status).toBe(400);
    expect(wrong.body.fields.currentPassword).toBeDefined();
    expect(short.body.fields.newPassword).toMatch(/10/);
    expect(same.body.fields.newPassword).toMatch(/different/);
  });

  test('signs out other devices but keeps this one', async () => {
    const sam = await asStandard();
    const { agent: otherDevice } = await login(sam.user.email, sam.user.password);

    await sam.agent
      .post('/api/auth/password')
      .send({ currentPassword: sam.user.password, newPassword: 'a-brand-new-password' });

    expect((await sam.agent.get('/api/auth/me')).status).toBe(200);
    expect((await otherDevice.get('/api/auth/me')).status).toBe(401);
  });
});

describe('PATCH /api/users/:id', () => {
  test('anyone edits their own name and department, but not their role (FR-USR-03)', async () => {
    const sam = await asStandard();
    const res = await sam.agent
      .patch(`/api/users/${sam.user.id}`)
      .send({ fullName: 'Samir Patel', department: 'Physics', systemRole: 'admin', status: 'active' });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ full_name: 'Samir Patel', department: 'Physics', system_role: 'standard' });
  });

  test('a standard user cannot edit someone else (AC-02)', async () => {
    const sam = await asStandard();
    const other = await makeUser({ email: 'other@example.edu' });
    const res = await sam.agent.patch(`/api/users/${other.id}`).send({ fullName: 'Hacked' });
    expect(res.status).toBe(403);
  });

  test('an admin edits anyone, including role and email (FR-USR-02)', async () => {
    const admin = await asAdmin();
    const other = await makeUser({ email: 'other@example.edu' });
    const res = await admin.agent
      .patch(`/api/users/${other.id}`)
      .send({ email: 'renamed@example.edu', systemRole: 'admin' });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: 'renamed@example.edu', system_role: 'admin' });
  });

  test('deactivating someone logs them out everywhere and blocks login, but keeps their record', async () => {
    const admin = await asAdmin();
    const sam = await asStandard();

    const res = await admin.agent.patch(`/api/users/${sam.user.id}`).send({ status: 'deactivated' });
    expect(res.status).toBe(200);

    expect((await sam.agent.get('/api/auth/me')).status).toBe(401);
    expect((await login(sam.user.email, sam.user.password)).res.status).toBe(401);

    const list = await admin.agent.get('/api/users?all=1');
    expect(list.body.users.find((u) => u.id === sam.user.id).status).toBe('deactivated');

    // Reactivating lets them back in.
    await admin.agent.patch(`/api/users/${sam.user.id}`).send({ status: 'active' });
    expect((await login(sam.user.email, sam.user.password)).res.status).toBe(200);
  });

  test('the last active admin cannot be demoted or deactivated', async () => {
    const admin = await asAdmin();
    const demote = await admin.agent.patch(`/api/users/${admin.user.id}`).send({ systemRole: 'standard' });
    const deactivate = await admin.agent.patch(`/api/users/${admin.user.id}`).send({ status: 'deactivated' });
    expect(demote.status).toBe(409);
    expect(deactivate.status).toBe(409);
  });

  test('with a second admin, an admin can step down', async () => {
    const admin = await asAdmin();
    await makeUser({ email: 'admin2@example.edu', systemRole: 'admin' });
    const res = await admin.agent.patch(`/api/users/${admin.user.id}`).send({ systemRole: 'standard' });
    expect(res.status).toBe(200);
  });

  test('two admins demoting each other at once still leaves one admin', async () => {
    const a = await asAdmin();
    const b = await loggedIn({ email: 'admin2@example.edu', systemRole: 'admin' });

    await Promise.all([
      a.agent.patch(`/api/users/${b.user.id}`).send({ systemRole: 'standard' }),
      b.agent.patch(`/api/users/${a.user.id}`).send({ systemRole: 'standard' }),
    ]);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM users WHERE system_role = 'admin' AND status = 'active'",
    );
    expect(rows[0].n).toBe(1);
  });

  test('a taken email gives 409', async () => {
    const admin = await asAdmin();
    const other = await makeUser({ email: 'other@example.edu' });
    const res = await admin.agent.patch(`/api/users/${other.id}`).send({ email: 'Admin@example.edu' });
    expect(res.status).toBe(409);
  });
});

describe('GET /api/users?all=1', () => {
  test('admins see everyone, deactivated included; others get 403', async () => {
    const admin = await asAdmin();
    const sam = await asStandard();
    await pool.query("UPDATE users SET status = 'deactivated' WHERE id = $1", [sam.user.id]);

    const res = await admin.agent.get('/api/users?all=1');
    expect(res.body.users.map((u) => u.email).sort()).toEqual(['admin@example.edu', 'sam@example.edu']);

    const other = await loggedIn({ email: 'x@example.edu' });
    expect((await other.agent.get('/api/users?all=1')).status).toBe(403);
  });
});

describe('POST /api/users/import (UC-07, FR-USR-04)', () => {
  test('creates the valid rows and reports each failed row with its line number', async () => {
    const admin = await asAdmin();
    const csv = [
      'Name,Email,Department',
      '"Lee, Jordan",jordan@example.edu,Engineering',
      'No Email,,Math',
      'Bad Email,not-an-email,Math',
      'Ada Again,ADMIN@example.edu,',
      'Dup One,dup@example.edu,',
      'Dup Two,dup@example.edu,',
      '',
      'Kim Park,kim@example.edu,',
    ].join('\r\n');

    const res = await admin.agent.post('/api/users/import').send({ csv });

    expect(res.status).toBe(200);
    expect(res.body.created.map((c) => c.user.full_name)).toEqual(['Lee, Jordan', 'Dup One', 'Kim Park']);
    expect(res.body.created.every((c) => c.user.must_change_password && c.temporaryPassword)).toBe(true);
    expect(res.body.failed.map((f) => f.line)).toEqual([3, 4, 5, 7]);
    expect(res.body.failed[3].errors[0]).toMatch(/earlier in the file/);

    // The imported accounts work with their temporary passwords.
    const jordan = res.body.created[0];
    expect((await login('jordan@example.edu', jordan.temporaryPassword)).res.status).toBe(200);
  });

  test('a missing header, an empty file, or junk gives a clear 400', async () => {
    const admin = await asAdmin();
    const noHeader = await admin.agent.post('/api/users/import').send({ csv: 'Full Name,Mail\nA,a@x.edu' });
    const headerOnly = await admin.agent.post('/api/users/import').send({ csv: 'name,email\n' });
    const nothing = await admin.agent.post('/api/users/import').send({ csv: '   ' });
    const broken = await admin.agent.post('/api/users/import').send({ csv: 'name,email\n"unclosed,a@x.edu' });

    expect(noHeader.status).toBe(400);
    expect(noHeader.body.error).toMatch(/name, email/);
    expect(headerOnly.status).toBe(400);
    expect(nothing.status).toBe(400);
    expect(broken.status).toBe(400);
  });

  test('only admins can import', async () => {
    const sam = await asStandard();
    const res = await sam.agent.post('/api/users/import').send({ csv: 'name,email\nA,a@example.edu' });
    expect(res.status).toBe(403);
  });
});
