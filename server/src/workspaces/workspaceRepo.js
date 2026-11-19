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
    return { ...workspace, channel_id: conv[0].id, role: 'owner', member_count: 1 };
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

// channel_id is the workspace chat (FR-WS-05). The Chat tab opens it,
// and the routes use it to move people in and out of its socket room.
async function findById(id) {
  const { rows } = await query(
    `SELECT w.id, w.name, w.type, w.description, w.archived, w.created_by, w.created_at,
            c.id AS channel_id
       FROM workspaces w
       LEFT JOIN conversations c ON c.workspace_id = w.id AND c.type = 'workspace'
      WHERE w.id = $1`,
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

// Same columns for the member list and for a single new member, so the
// page can drop a new row in without reloading.
const MEMBER_COLUMNS = 'u.id, u.full_name, u.email, u.department, m.role, m.joined_at';

async function listMembers(workspaceId) {
  const { rows } = await query(
    `SELECT ${MEMBER_COLUMNS}
       FROM workspace_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = $1
      ORDER BY m.role DESC, lower(u.full_name)`,
    [workspaceId],
  );
  return rows;
}

// FR-WS-02: add someone as a regular member. They also join the workspace
// chat channel, otherwise they'd be in the workspace but locked out of its chat.
// If they're already a member, the primary key throws error 23505 and the
// route turns that into a 409.
async function addMember(workspaceId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`,
      [workspaceId, userId],
    );
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id)
       SELECT id, $2 FROM conversations WHERE type = 'workspace' AND workspace_id = $1
       ON CONFLICT DO NOTHING`,
      [workspaceId, userId],
    );

    const { rows } = await client.query(
      `SELECT ${MEMBER_COLUMNS}
         FROM workspace_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.workspace_id = $1 AND m.user_id = $2`,
      [workspaceId, userId],
    );

    await client.query('COMMIT');
    return rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// FR-WS-02 and FR-WS-06: remove a member, but never the last owner.
// Returns 'removed', 'not_member', or 'last_owner' so the route can pick
// the right response.
//
// FOR UPDATE locks this workspace's member rows until we commit. Without
// it, two owners removing each other at the same moment could both pass
// the "is there another owner?" check and leave the workspace with none.
async function removeMember(workspaceId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT user_id, role FROM workspace_members WHERE workspace_id = $1 FOR UPDATE',
      [workspaceId],
    );
    const target = rows.find((r) => r.user_id === userId);
    if (!target) {
      await client.query('ROLLBACK');
      return 'not_member';
    }

    const owners = rows.filter((r) => r.role === 'owner').length;
    if (target.role === 'owner' && owners === 1) {
      await client.query('ROLLBACK');
      return 'last_owner';
    }

    await client.query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [
      workspaceId,
      userId,
    ]);
    // FR-TSK-03: only members can be assignees, so their tasks here go
    // back to unassigned. The tasks themselves stay on the board.
    await client.query(
      'UPDATE tasks SET assignee_id = NULL, updated_at = now() WHERE workspace_id = $1 AND assignee_id = $2',
      [workspaceId, userId],
    );
    // Take them out of the workspace chat too. Their old messages stay.
    await client.query(
      `DELETE FROM conversation_members
        WHERE user_id = $2
          AND conversation_id IN (
            SELECT id FROM conversations WHERE type = 'workspace' AND workspace_id = $1
          )`,
      [workspaceId, userId],
    );

    await client.query('COMMIT');
    return 'removed';
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Rename, edit the description, archive, or unarchive. changes only holds
// the fields the caller sent, e.g. { name } or { archived: true }.
//
// Column names come from this fixed list, never from the request, so
// building the SET clause from them is safe. The values still go in as
// $1, $2... parameters like everywhere else.
const EDITABLE = ['name', 'description', 'archived'];

async function update(workspaceId, changes) {
  const fields = EDITABLE.filter((col) => col in changes);
  const sets = fields.map((col, i) => `${col} = $${i + 2}`);
  const values = fields.map((col) => changes[col]);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `UPDATE workspaces SET ${sets.join(', ')}
        WHERE id = $1
        RETURNING id, name, type, description, archived, created_by, created_at`,
      [workspaceId, ...values],
    );

    // The chat channel was created with the workspace name as its title,
    // so keep the two in sync.
    if ('name' in changes) {
      await client.query(
        `UPDATE conversations SET title = $2 WHERE type = 'workspace' AND workspace_id = $1`,
        [workspaceId, changes.name],
      );
    }

    await client.query('COMMIT');
    return rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Promote a member to owner or step an owner down to member.
// Returns 'not_member', 'last_owner', or the updated member row.
//
// Same FOR UPDATE lock as removeMember, and for the same reason: two
// owners demoting each other at once must not leave zero owners (FR-WS-06).
async function setMemberRole(workspaceId, userId, role) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT user_id, role FROM workspace_members WHERE workspace_id = $1 FOR UPDATE',
      [workspaceId],
    );
    const target = rows.find((r) => r.user_id === userId);
    if (!target) {
      await client.query('ROLLBACK');
      return 'not_member';
    }

    const owners = rows.filter((r) => r.role === 'owner').length;
    if (target.role === 'owner' && role === 'member' && owners === 1) {
      await client.query('ROLLBACK');
      return 'last_owner';
    }

    await client.query(
      'UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, userId, role],
    );
    const { rows: member } = await client.query(
      `SELECT ${MEMBER_COLUMNS}
         FROM workspace_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.workspace_id = $1 AND m.user_id = $2`,
      [workspaceId, userId],
    );

    await client.query('COMMIT');
    return member[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  create,
  listForUser,
  findById,
  getMembership,
  listMembers,
  addMember,
  removeMember,
  update,
  setMemberRole,
};
