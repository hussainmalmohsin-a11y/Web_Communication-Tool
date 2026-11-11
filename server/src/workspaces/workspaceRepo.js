const { pool, query } = require('../db/pool');

// Creating a workspace touches four tables, so it runs as one transaction.
// Either all of it lands or none of it does.
async function create({ name, type, description, userId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO workspaces (name, type, description, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, type, description, archived, created_at`,
      [name, type, description, userId],
    );
    const workspace = rows[0];

    // FR-WS-01: the creator becomes the owner
    await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [workspace.id, userId],
    );

    // FR-WS-05: every workspace gets its own chat channel
    const { rows: conv } = await client.query(
      `INSERT INTO conversations (type, workspace_id, title, created_by)
       VALUES ('workspace', $1, $2, $3)
       RETURNING id`,
      [workspace.id, name, userId],
    );
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)`,
      [conv[0].id, userId],
    );

    await client.query('COMMIT');
    return { ...workspace, role: 'owner', member_count: 1 };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// FR-WS-03: users see the workspaces they belong to. Admins see all of them.
// role is null when an admin is looking at a workspace they aren't in.
async function listForUser(user) {
  const isAdmin = user.system_role === 'admin';
  const { rows } = await query(
    `SELECT w.id, w.name, w.type, w.description, w.archived, w.created_at,
            mine.role,
            (SELECT count(*)::int FROM workspace_members m WHERE m.workspace_id = w.id) AS member_count
       FROM workspaces w
       LEFT JOIN workspace_members mine
              ON mine.workspace_id = w.id AND mine.user_id = $1
      WHERE $2 OR mine.user_id IS NOT NULL
      ORDER BY w.archived, lower(w.name)`,
    [user.id, isAdmin],
  );
  return rows;
}

async function findById(id) {
  const { rows } = await query(
    `SELECT id, name, type, description, archived, created_by, created_at
       FROM workspaces WHERE id = $1`,
    [id],
  );
  return rows[0] || null;
}

async function getMembership(workspaceId, userId) {
  const { rows } = await query(
    'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
    [workspaceId, userId],
  );
  return rows[0] || null;
}

async function listMembers(workspaceId) {
  const { rows } = await query(
    `SELECT u.id, u.full_name, u.email, u.department, m.role, m.joined_at
       FROM workspace_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = $1
      ORDER BY m.role DESC, lower(u.full_name)`,
    [workspaceId],
  );
  return rows;
}

module.exports = { create, listForUser, findById, getMembership, listMembers };
