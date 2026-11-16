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

// An owner with a fresh workspace, plus one other user who isn't in it yet.
async function setup() {
  const owner = await loggedIn({ email: 'owner@example.edu', fullName: 'Olivia Owner' });
  const other = await loggedIn({ email: 'sam@example.edu', fullName: 'Sam Patel' });
  const res = await owner.agent
    .post('/api/workspaces')
    .send({ name: 'Curriculum Committee', type: 'committee' });
  return { owner, other, wsId: res.body.workspace.id };
}

async function isInChannel(wsId, userId) {
  const { rows } = await pool.query(
    `SELECT 1 FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
      WHERE c.type = 'workspace' AND c.workspace_id = $1 AND cm.user_id = $2`,
    [wsId, userId],
  );
  return rows.length === 1;
}

describe('POST /api/workspaces/:id/members', () => {
  test('the owner adds someone as a member', async () => {
    const { owner, other, wsId } = await setup();
    const res = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });

    expect(res.status).toBe(201);
    expect(res.body.member).toMatchObject({ id: other.user.id, full_name: 'Sam Patel', role: 'member' });
    expect(res.body.member.password_hash).toBeUndefined();
  });

  test('the new member can now open the workspace', async () => {
    const { owner, other, wsId } = await setup();
    await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });

    const res = await other.agent.get(`/api/workspaces/${wsId}`);
    expect(res.status).toBe(200);
    expect(res.body.workspace.role).toBe('member');
    expect(res.body.members).toHaveLength(2);
  });

  test('the new member is added to the workspace chat channel', async () => {
    const { owner, other, wsId } = await setup();
    await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    expect(await isInChannel(wsId, other.user.id)).toBe(true);
  });

  test('adding the same person twice gives 409', async () => {
    const { owner, other, wsId } = await setup();
    await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    const res = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    expect(res.status).toBe(409);
  });

  test('a regular member cannot add people', async () => {
    const { owner, other, wsId } = await setup();
    await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    const third = await makeUser({ email: 'riley@example.edu' });

    const res = await other.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: third.id });
    expect(res.status).toBe(403);
  });

  test('an outsider gets 404, not 403', async () => {
    const { other, wsId } = await setup();
    const res = await other.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    expect(res.status).toBe(404);
  });

  test('an admin can add people to any workspace', async () => {
    const { other, wsId } = await setup();
    const admin = await loggedIn({ email: 'admin@example.edu', systemRole: 'admin' });
    const res = await admin.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    expect(res.status).toBe(201);
  });

  test('rejects a missing or junk user id', async () => {
    const { owner, wsId } = await setup();
    const missing = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({});
    const junk = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: 'abc' });
    expect(missing.status).toBe(400);
    expect(junk.status).toBe(400);
  });

  test('cannot add a user who does not exist or is deactivated', async () => {
    const { owner, other, wsId } = await setup();
    await pool.query("UPDATE users SET status = 'deactivated' WHERE id = $1", [other.user.id]);

    const ghost = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: 9999 });
    const gone = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    expect(ghost.status).toBe(404);
    expect(gone.status).toBe(404);
  });

  test('an archived workspace is read-only', async () => {
    const { owner, other, wsId } = await setup();
    await pool.query('UPDATE workspaces SET archived = true WHERE id = $1', [wsId]);

    const res = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: other.user.id });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/archived/);
  });
});

describe('DELETE /api/workspaces/:id/members/:userId', () => {
  async function withMember() {
    const ctx = await setup();
    await ctx.owner.agent.post(`/api/workspaces/${ctx.wsId}/members`).send({ userId: ctx.other.user.id });
    return ctx;
  }

  test('the owner removes a member', async () => {
    const { owner, other, wsId } = await withMember();
    const res = await owner.agent.delete(`/api/workspaces/${wsId}/members/${other.user.id}`);
    expect(res.status).toBe(204);

    const after = await owner.agent.get(`/api/workspaces/${wsId}`);
    expect(after.body.members.map((m) => m.id)).toEqual([owner.user.id]);
  });

  test('a removed member loses access and leaves the chat channel', async () => {
    const { owner, other, wsId } = await withMember();
    await owner.agent.delete(`/api/workspaces/${wsId}/members/${other.user.id}`);

    const res = await other.agent.get(`/api/workspaces/${wsId}`);
    expect(res.status).toBe(404);
    expect(await isInChannel(wsId, other.user.id)).toBe(false);
  });

  test('a regular member cannot remove anyone', async () => {
    const { owner, other, wsId } = await withMember();
    const res = await other.agent.delete(`/api/workspaces/${wsId}/members/${owner.user.id}`);
    expect(res.status).toBe(403);
  });

  test('the last owner cannot be removed (FR-WS-06)', async () => {
    const { owner, wsId } = await withMember();
    const res = await owner.agent.delete(`/api/workspaces/${wsId}/members/${owner.user.id}`);
    expect(res.status).toBe(409);
  });

  test('an owner can be removed when another owner is left', async () => {
    const { owner, other, wsId } = await withMember();
    await pool.query(
      "UPDATE workspace_members SET role = 'owner' WHERE workspace_id = $1 AND user_id = $2",
      [wsId, other.user.id],
    );
    const res = await owner.agent.delete(`/api/workspaces/${wsId}/members/${owner.user.id}`);
    expect(res.status).toBe(204);
  });

  test('two owners removing each other at once still leaves one owner', async () => {
    const { owner, other, wsId } = await withMember();
    await pool.query(
      "UPDATE workspace_members SET role = 'owner' WHERE workspace_id = $1 AND user_id = $2",
      [wsId, other.user.id],
    );

    const results = await Promise.all([
      owner.agent.delete(`/api/workspaces/${wsId}/members/${other.user.id}`),
      other.agent.delete(`/api/workspaces/${wsId}/members/${owner.user.id}`),
    ]);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM workspace_members WHERE workspace_id = $1 AND role = 'owner'",
      [wsId],
    );

    // One removal wins. The other fails with 404 (the caller was already
    // removed) or 409 (they'd be the last owner), depending on timing.
    const statuses = results.map((r) => r.status).sort();
    expect(rows[0].n).toBe(1);
    expect(statuses[0]).toBe(204);
    expect([404, 409]).toContain(statuses[1]);
  });

  test('removing someone who is not a member gives 404', async () => {
    const { owner, wsId } = await setup();
    const res = await owner.agent.delete(`/api/workspaces/${wsId}/members/9999`);
    const junk = await owner.agent.delete(`/api/workspaces/${wsId}/members/abc`);
    expect(res.status).toBe(404);
    expect(junk.status).toBe(404);
  });
});

describe('PATCH /api/workspaces/:id/members/:userId', () => {
  async function withMember() {
    const ctx = await setup();
    await ctx.owner.agent.post(`/api/workspaces/${ctx.wsId}/members`).send({ userId: ctx.other.user.id });
    return ctx;
  }

  test('the owner promotes a member to owner', async () => {
    const { owner, other, wsId } = await withMember();
    const res = await owner.agent
      .patch(`/api/workspaces/${wsId}/members/${other.user.id}`)
      .send({ role: 'owner' });

    expect(res.status).toBe(200);
    expect(res.body.member).toMatchObject({ id: other.user.id, role: 'owner' });
  });

  test('ownership can be handed over: promote, then step down', async () => {
    const { owner, other, wsId } = await withMember();
    await owner.agent.patch(`/api/workspaces/${wsId}/members/${other.user.id}`).send({ role: 'owner' });
    const stepDown = await owner.agent
      .patch(`/api/workspaces/${wsId}/members/${owner.user.id}`)
      .send({ role: 'member' });

    expect(stepDown.status).toBe(200);
    expect(stepDown.body.member.role).toBe('member');

    // The old owner is now a regular member and can't manage anymore.
    const third = await makeUser({ email: 'riley@example.edu' });
    const add = await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: third.id });
    expect(add.status).toBe(403);
  });

  test('the last owner cannot step down (FR-WS-06)', async () => {
    const { owner, wsId } = await withMember();
    const res = await owner.agent
      .patch(`/api/workspaces/${wsId}/members/${owner.user.id}`)
      .send({ role: 'member' });
    expect(res.status).toBe(409);
  });

  test('two owners demoting each other at once still leaves one owner', async () => {
    const { owner, other, wsId } = await withMember();
    await owner.agent.patch(`/api/workspaces/${wsId}/members/${other.user.id}`).send({ role: 'owner' });

    const results = await Promise.all([
      owner.agent.patch(`/api/workspaces/${wsId}/members/${other.user.id}`).send({ role: 'member' }),
      other.agent.patch(`/api/workspaces/${wsId}/members/${owner.user.id}`).send({ role: 'member' }),
    ]);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM workspace_members WHERE workspace_id = $1 AND role = 'owner'",
      [wsId],
    );

    // One wins. The other gets 403 (the caller was already demoted before
    // the permission check) or 409 (they'd remove the last owner).
    const statuses = results.map((r) => r.status).sort();
    expect(rows[0].n).toBe(1);
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
  });

  test('a regular member cannot change roles', async () => {
    const { other, wsId } = await withMember();
    const res = await other.agent
      .patch(`/api/workspaces/${wsId}/members/${other.user.id}`)
      .send({ role: 'owner' });
    expect(res.status).toBe(403);
  });

  test('roles cannot change in an archived workspace', async () => {
    const { owner, other, wsId } = await withMember();
    await pool.query('UPDATE workspaces SET archived = true WHERE id = $1', [wsId]);

    const res = await owner.agent
      .patch(`/api/workspaces/${wsId}/members/${other.user.id}`)
      .send({ role: 'owner' });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/archived/);
  });

  test('rejects a role that is not owner or member', async () => {
    const { owner, other, wsId } = await withMember();
    const res = await owner.agent
      .patch(`/api/workspaces/${wsId}/members/${other.user.id}`)
      .send({ role: 'admin' });
    expect(res.status).toBe(400);
    expect(res.body.fields.role).toBeDefined();
  });

  test('changing the role of someone who is not a member gives 404', async () => {
    const { owner, wsId } = await setup();
    const res = await owner.agent.patch(`/api/workspaces/${wsId}/members/9999`).send({ role: 'owner' });
    expect(res.status).toBe(404);
  });
});
