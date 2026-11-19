const { query } = require('../db/pool');

// Same columns everywhere a task is returned, so the board can swap in
// whatever the server sends without reloading.
const TASK_COLUMNS = `
  t.id, t.workspace_id, t.title, t.description, t.status, t.priority,
  t.assignee_id, a.full_name AS assignee_name,
  t.due_date, t.created_by, c.full_name AS creator_name,
  t.created_at, t.updated_at`;

const TASK_JOINS = `
  LEFT JOIN users a ON a.id = t.assignee_id
  LEFT JOIN users c ON c.id = t.created_by`;

// Card order inside a column: soonest due first (no due date last),
// then high before medium before low, then oldest first.
const TASK_ORDER = `
  t.due_date NULLS LAST,
  CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
  t.created_at, t.id`;

// FR-TSK-01: everything on one workspace's board.
async function listForWorkspace(workspaceId) {
  const { rows } = await query(
    `SELECT ${TASK_COLUMNS} FROM tasks t ${TASK_JOINS}
      WHERE t.workspace_id = $1
      ORDER BY ${TASK_ORDER}`,
    [workspaceId],
  );
  return rows;
}

// workspace_archived comes along so the route can apply FR-WS-04
// without a second query.
async function findById(id) {
  const { rows } = await query(
    `SELECT ${TASK_COLUMNS}, w.archived AS workspace_archived
       FROM tasks t ${TASK_JOINS}
       JOIN workspaces w ON w.id = t.workspace_id
      WHERE t.id = $1`,
    [id],
  );
  return rows[0] || null;
}

// UC-04: a new task always starts in To Do, so status isn't taken here.
async function create({ workspaceId, title, description, priority, assigneeId, dueDate, createdBy }) {
  const { rows } = await query(
    `WITH t AS (
       INSERT INTO tasks (workspace_id, title, description, priority, assignee_id, due_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *
     )
     SELECT ${TASK_COLUMNS} FROM t ${TASK_JOINS}`,
    [workspaceId, title, description, priority, assigneeId, dueDate, createdBy],
  );
  return rows[0];
}

// Request field name -> column name. Only these can ever be set, and the
// column names come from here, never from the request.
const EDITABLE = {
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  assigneeId: 'assignee_id',
  dueDate: 'due_date',
};

// UC-05: only saves if nobody changed the task since the caller loaded it.
// Returns the updated task, or null if it changed (or was deleted) meanwhile.
//
// date_trunc is needed because Postgres keeps microseconds, but a
// JavaScript Date (and so the JSON the browser sends back) only keeps
// milliseconds. Without it, the two would never match.
//
// Because we compare at millisecond level, every save must move
// updated_at by at least 1 ms. Otherwise two saves in the same
// millisecond would look like the same version. GREATEST picks the later
// of "now" and "old value plus 1 ms".
const BUMP_VERSION = "updated_at = GREATEST(now(), updated_at + interval '1 millisecond')";

async function update(id, changes, expectedUpdatedAt) {
  const fields = Object.keys(EDITABLE).filter((key) => key in changes);
  const sets = fields.map((key, i) => `${EDITABLE[key]} = $${i + 3}`);
  const values = fields.map((key) => changes[key]);

  const { rows } = await query(
    `WITH t AS (
       UPDATE tasks SET ${[...sets, BUMP_VERSION].join(', ')}
        WHERE id = $1 AND date_trunc('milliseconds', updated_at) = $2::timestamptz
        RETURNING *
     )
     SELECT ${TASK_COLUMNS} FROM t ${TASK_JOINS}`,
    [id, expectedUpdatedAt, ...values],
  );
  return rows[0] || null;
}

async function remove(id) {
  await query('DELETE FROM tasks WHERE id = $1', [id]);
}

// FR-TSK-07: My Tasks across every workspace I'm still in.
// Open tasks first, each group sorted the same way as the board.
async function listForAssignee(userId) {
  const { rows } = await query(
    `SELECT ${TASK_COLUMNS}, w.name AS workspace_name, w.archived AS workspace_archived
       FROM tasks t ${TASK_JOINS}
       JOIN workspaces w ON w.id = t.workspace_id
       JOIN workspace_members m ON m.workspace_id = t.workspace_id AND m.user_id = $1
      WHERE t.assignee_id = $1
      ORDER BY t.status = 'done', ${TASK_ORDER}`,
    [userId],
  );
  return rows;
}

module.exports = { listForWorkspace, findById, create, update, remove, listForAssignee };
