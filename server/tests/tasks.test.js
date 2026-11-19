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

// An owner, two regular members, and one outsider, all in one workspace.
async function setup() {
  const owner = await loggedIn({ email: 'owner@example.edu', fullName: 'Olivia Owner' });
  const ana = await loggedIn({ email: 'ana@example.edu', fullName: 'Ana Lopez' });
  const ben = await loggedIn({ email: 'ben@example.edu', fullName: 'Ben Kim' });
  const outsider = await loggedIn({ email: 'out@example.edu', fullName: 'Oscar Out' });

  const ws = await owner.agent.post('/api/workspaces').send({ name: 'Accreditation', type: 'committee' });
  const wsId = ws.body.workspace.id;
  for (const person of [ana, ben]) {
    await owner.agent.post(`/api/workspaces/${wsId}/members`).send({ userId: person.user.id });
  }
  return { owner, ana, ben, outsider, wsId };
}

const board = (who, wsId) => who.agent.get(`/api/workspaces/${wsId}/tasks`);
const createTask = (who, wsId, body) => who.agent.post(`/api/workspaces/${wsId}/tasks`).send(body);
const patchTask = (who, task, body) =>
  who.agent.patch(`/api/tasks/${task.id}`).send({ updatedAt: task.updated_at, ...body });

describe('POST /api/workspaces/:id/tasks', () => {
  test('a member creates a task that starts in To Do with medium priority (UC-04)', async () => {
    const { ana, wsId } = await setup();
    const res = await createTask(ana, wsId, { title: '  Draft self-study  ', status: 'done' });

    expect(res.status).toBe(201);
    expect(res.body.task).toMatchObject({
      title: 'Draft self-study',
      status: 'todo', // status in the body is ignored on create
      priority: 'medium',
      assignee_id: null,
      due_date: null,
      creator_name: 'Ana Lopez',
    });
  });

  test('assigns to a member and keeps the due date exactly as sent', async () => {
    const { ana, ben, wsId } = await setup();
    const res = await createTask(ana, wsId, {
      title: 'Collect syllabi',
      assigneeId: ben.user.id,
      dueDate: '2026-12-01',
      priority: 'high',
      description: 'All fall courses',
    });

    expect(res.status).toBe(201);
    expect(res.body.task).toMatchObject({
      assignee_id: ben.user.id,
      assignee_name: 'Ben Kim',
      due_date: '2026-12-01',
      priority: 'high',
    });
  });

  test('rejects an assignee who is not in the workspace (FR-TSK-03)', async () => {
    const { ana, outsider, wsId } = await setup();
    const res = await createTask(ana, wsId, { title: 'X', assigneeId: outsider.user.id });
    expect(res.status).toBe(400);
    expect(res.body.fields.assigneeId).toBeDefined();
  });

  test('reports bad fields, including impossible dates', async () => {
    const { ana, wsId } = await setup();
    const res = await createTask(ana, wsId, {
      title: ' ',
      priority: 'urgent',
      dueDate: '2026-02-30',
      assigneeId: 'abc',
    });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields).sort()).toEqual(['assigneeId', 'dueDate', 'priority', 'title']);
  });

  test('outsiders get 404 and cannot see the board', async () => {
    const { outsider, wsId } = await setup();
    const create = await createTask(outsider, wsId, { title: 'Sneaky' });
    const view = await board(outsider, wsId);
    expect(create.status).toBe(404);
    expect(view.status).toBe(404);
  });

  test('an archived workspace takes no new tasks', async () => {
    const { owner, ana, wsId } = await setup();
    await owner.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });
    const res = await createTask(ana, wsId, { title: 'Too late' });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/archived/);
  });
});

describe('GET /api/workspaces/:id/tasks', () => {
  test('orders by due date (none last), then priority, then oldest', async () => {
    const { ana, wsId } = await setup();
    await createTask(ana, wsId, { title: 'no date' });
    await createTask(ana, wsId, { title: 'later', dueDate: '2026-12-20' });
    await createTask(ana, wsId, { title: 'soon low', dueDate: '2026-12-01', priority: 'low' });
    await createTask(ana, wsId, { title: 'soon high', dueDate: '2026-12-01', priority: 'high' });

    const res = await board(ana, wsId);
    expect(res.body.tasks.map((t) => t.title)).toEqual(['soon high', 'soon low', 'later', 'no date']);
  });
});

describe('PATCH /api/tasks/:id', () => {
  test('moves a task through all four columns (FR-TSK-01, FR-TSK-04)', async () => {
    const { ana, wsId } = await setup();
    let task = (await createTask(ana, wsId, { title: 'Move me' })).body.task;

    for (const status of ['in_progress', 'in_review', 'done', 'todo']) {
      const res = await patchTask(ana, task, { status });
      expect(res.status).toBe(200);
      expect(res.body.task.status).toBe(status);
      task = res.body.task;
    }
  });

  test('the creator, the assignee, and an owner can edit (FR-TSK-08)', async () => {
    const { owner, ana, ben, wsId } = await setup();
    let task = (await createTask(ana, wsId, { title: 'Shared', assigneeId: ben.user.id })).body.task;

    for (const who of [ana, ben, owner]) {
      const res = await patchTask(who, task, { priority: 'high' });
      expect(res.status).toBe(200);
      task = res.body.task;
    }
  });

  test('a member who is neither creator nor assignee cannot edit', async () => {
    const { ana, ben, wsId } = await setup();
    const task = (await createTask(ana, wsId, { title: 'Mine' })).body.task;
    const res = await patchTask(ben, task, { title: 'Ours now' });
    expect(res.status).toBe(403);
  });

  test('an outsider gets 404', async () => {
    const { ana, outsider, wsId } = await setup();
    const task = (await createTask(ana, wsId, { title: 'Private' })).body.task;
    const res = await patchTask(outsider, task, { title: 'Hi' });
    expect(res.status).toBe(404);
  });

  test('a stale edit is rejected with the current version (UC-05)', async () => {
    const { owner, ana, wsId } = await setup();
    const task = (await createTask(ana, wsId, { title: 'Contested' })).body.task;

    // Owner saves first, using the same version Ana is looking at.
    const first = await patchTask(owner, task, { status: 'in_progress' });
    const second = await patchTask(ana, task, { status: 'done' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(second.body.task.status).toBe('in_progress');
    expect(second.body.task.workspace_archived).toBeUndefined();
  });

  test('editing a deleted task gives 404', async () => {
    const { ana, wsId } = await setup();
    const task = (await createTask(ana, wsId, { title: 'Gone soon' })).body.task;
    await ana.agent.delete(`/api/tasks/${task.id}`);
    const res = await patchTask(ana, task, { title: 'Too late' });
    expect(res.status).toBe(404);
  });

  test('needs updatedAt and at least one change', async () => {
    const { ana, wsId } = await setup();
    const task = (await createTask(ana, wsId, { title: 'Needs version' })).body.task;

    const noVersion = await ana.agent.patch(`/api/tasks/${task.id}`).send({ title: 'x' });
    const nothing = await patchTask(ana, task, {});
    expect(noVersion.status).toBe(400);
    expect(nothing.status).toBe(400);
  });

  test('can clear the assignee and due date, but not assign an outsider', async () => {
    const { ana, ben, outsider, wsId } = await setup();
    const task = (await createTask(ana, wsId, { title: 'T', assigneeId: ben.user.id, dueDate: '2026-12-01' })).body.task;

    const cleared = await patchTask(ana, task, { assigneeId: null, dueDate: null });
    expect(cleared.body.task).toMatchObject({ assignee_id: null, due_date: null });

    const bad = await patchTask(ana, cleared.body.task, { assigneeId: outsider.user.id });
    expect(bad.status).toBe(400);
  });

  test('tasks in an archived workspace are read-only', async () => {
    const { owner, ana, wsId } = await setup();
    const task = (await createTask(ana, wsId, { title: 'Frozen' })).body.task;
    await owner.agent.patch(`/api/workspaces/${wsId}`).send({ archived: true });

    const res = await patchTask(ana, task, { status: 'done' });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/archived/);
  });
});

describe('DELETE /api/tasks/:id', () => {
  test('the creator or an owner can delete, the assignee cannot (FR-TSK-08)', async () => {
    const { owner, ana, ben, wsId } = await setup();
    const one = (await createTask(ana, wsId, { title: 'One', assigneeId: ben.user.id })).body.task;
    const two = (await createTask(ana, wsId, { title: 'Two' })).body.task;

    const byAssignee = await ben.agent.delete(`/api/tasks/${one.id}`);
    const byCreator = await ana.agent.delete(`/api/tasks/${one.id}`);
    const byOwner = await owner.agent.delete(`/api/tasks/${two.id}`);

    expect(byAssignee.status).toBe(403);
    expect(byCreator.status).toBe(204);
    expect(byOwner.status).toBe(204);
    expect((await board(ana, wsId)).body.tasks).toHaveLength(0);
  });
});

describe('removing a member', () => {
  test('unassigns their tasks in that workspace but keeps the tasks', async () => {
    const { owner, ana, ben, wsId } = await setup();
    await createTask(ana, wsId, { title: 'Bens job', assigneeId: ben.user.id });
    await owner.agent.delete(`/api/workspaces/${wsId}/members/${ben.user.id}`);

    const res = await board(ana, wsId);
    expect(res.body.tasks).toHaveLength(1);
    expect(res.body.tasks[0].assignee_id).toBeNull();
  });
});

describe('GET /api/me/tasks', () => {
  test('lists my tasks across workspaces, open ones first (FR-TSK-07)', async () => {
    const { owner, ana, ben, wsId } = await setup();
    const other = await ana.agent.post('/api/workspaces').send({ name: 'Library', type: 'committee' });
    const otherId = other.body.workspace.id;

    const done = (await createTask(ana, wsId, { title: 'Finished', assigneeId: ana.user.id })).body.task;
    await patchTask(ana, done, { status: 'done' });
    await createTask(ana, otherId, { title: 'Open elsewhere', assigneeId: ana.user.id, dueDate: '2026-12-05' });
    await createTask(owner, wsId, { title: 'Not mine', assigneeId: ben.user.id });

    const res = await ana.agent.get('/api/me/tasks');
    expect(res.body.tasks.map((t) => t.title)).toEqual(['Open elsewhere', 'Finished']);
    expect(res.body.tasks[0].workspace_name).toBe('Library');
  });
});
