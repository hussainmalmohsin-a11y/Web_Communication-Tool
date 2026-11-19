const db = require('../db/pool');

// Columns that are safe to send to the browser. Never include password_hash here.
// must_change_password tells the client to show the "pick a new password" screen.
const PUBLIC_COLUMNS =
  'id, email, full_name, department, system_role, status, must_change_password, created_at';

async function findByEmail(email) {
  const { rows } = await db.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  return rows[0] || null;
}

async function findById(id) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function create({
  email,
  passwordHash,
  fullName,
  department = null,
  systemRole = 'standard',
  mustChangePassword = false,
}) {
  const { rows } = await db.query(
    `INSERT INTO users (email, password_hash, full_name, department, system_role, must_change_password)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${PUBLIC_COLUMNS}`,
    [email.trim(), passwordHash, fullName, department, systemRole, mustChangePassword],
  );
  return rows[0];
}

async function recordFailedLogin(id, maxFailed, lockoutMs) {
  // Bump the counter, and lock the account once it reaches the limit.
  await db.query(
    `UPDATE users
        SET failed_logins = failed_logins + 1,
            locked_until = CASE
              WHEN failed_logins + 1 >= $2 THEN now() + ($3 || ' milliseconds')::interval
              ELSE locked_until
            END
      WHERE id = $1`,
    [id, maxFailed, String(lockoutMs)],
  );
}

async function resetFailedLogins(id) {
  await db.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [id]);
}

// In LIKE patterns % and _ are wildcards. Escape them so a search for
// "a_b" looks for that exact text instead of "a, any character, b".
function escapeLike(text) {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// FR-USR-05: directory search. Matches name or email anywhere, active users only.
async function search(text, limit = 20) {
  const pattern = `%${escapeLike(text)}%`;
  const { rows } = await db.query(
    `SELECT id, email, full_name, department
       FROM users
      WHERE status = 'active' AND (full_name ILIKE $1 OR email ILIKE $1)
      ORDER BY lower(full_name)
      LIMIT $2`,
    [pattern, limit],
  );
  return rows;
}

// Of the ids given, returns the ones that belong to active users.
// Used to check a whole group in one query instead of one per person.
async function findActiveIds(ids) {
  const { rows } = await db.query(
    "SELECT id FROM users WHERE id = ANY($1::int[]) AND status = 'active'",
    [ids],
  );
  return rows.map((r) => r.id);
}

// Admin user list (section 4.7): everyone, deactivated people included.
// NFR-CAP-01 expects about 200 users, so the cap of 500 is only a safety net.
async function listAll(text = '') {
  const pattern = `%${escapeLike(text)}%`;
  const { rows } = await db.query(
    `SELECT ${PUBLIC_COLUMNS}
       FROM users
      WHERE full_name ILIKE $1 OR email ILIKE $1 OR coalesce(department, '') ILIKE $1
      ORDER BY status, lower(full_name)
      LIMIT 500`,
    [pattern],
  );
  return rows;
}

// Request field name -> column. Column names only ever come from here.
const EDITABLE = {
  fullName: 'full_name',
  email: 'email',
  department: 'department',
  systemRole: 'system_role',
  status: 'status',
};

// Edit a user (FR-USR-02, FR-USR-03). Returns 'not_found', 'last_admin',
// or the updated user.
//
// The platform must always keep one active admin, or nobody could manage
// users anymore. Locking every active admin row with FOR UPDATE means two
// admins demoting each other at the same moment can't both pass the
// check, same idea as the last-owner rule for workspaces.
async function update(id, changes) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: admins } = await client.query(
      "SELECT id FROM users WHERE system_role = 'admin' AND status = 'active' FOR UPDATE",
    );
    const { rows: found } = await client.query(
      'SELECT id, system_role, status FROM users WHERE id = $1 FOR UPDATE',
      [id],
    );
    const target = found[0];
    if (!target) {
      await client.query('ROLLBACK');
      return 'not_found';
    }

    const isActiveAdmin = target.system_role === 'admin' && target.status === 'active';
    const losesAdmin =
      ('systemRole' in changes && changes.systemRole !== 'admin') ||
      ('status' in changes && changes.status !== 'active');
    if (isActiveAdmin && losesAdmin && admins.length === 1) {
      await client.query('ROLLBACK');
      return 'last_admin';
    }

    const fields = Object.keys(EDITABLE).filter((key) => key in changes);
    const sets = fields.map((key, i) => `${EDITABLE[key]} = $${i + 2}`);
    // Reactivating someone also clears any old login lockout.
    if (changes.status === 'active') sets.push('failed_logins = 0', 'locked_until = NULL');

    const { rows } = await client.query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
      [id, ...fields.map((key) => changes[key])],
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

// Only for checking a password. Kept apart from findById so the hash
// never ends up in something sent to the browser.
async function findPasswordHash(id) {
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [id]);
  return rows[0]?.password_hash || null;
}

// Sets a new password. mustChange is true for an admin reset (FR-AUTH-08)
// and false when the person picks their own (FR-AUTH-07).
async function setPassword(id, passwordHash, mustChange) {
  const { rows } = await db.query(
    `UPDATE users
        SET password_hash = $2, must_change_password = $3, failed_logins = 0, locked_until = NULL
      WHERE id = $1
      RETURNING ${PUBLIC_COLUMNS}`,
    [id, passwordHash, mustChange],
  );
  return rows[0] || null;
}

// Logs someone out everywhere by deleting their stored sessions.
// connect-pg-simple keeps each session as JSON, with the user id at
// sess.passport.user. ->> reads it as text, so compare with text.
// keepSid spares the session making the request, e.g. after changing
// your own password you stay logged in on this device only.
async function deleteSessions(userId, keepSid = null) {
  await db.query(
    `DELETE FROM session
      WHERE sess -> 'passport' ->> 'user' = $1::text
        AND ($2::text IS NULL OR sid <> $2)`,
    [userId, keepSid],
  );
}

// Of these emails, the ones already taken (lowercase). Used by the import.
async function existingEmails(emails) {
  const { rows } = await db.query(
    'SELECT lower(email) AS email FROM users WHERE lower(email) = ANY($1::text[])',
    [emails.map((e) => e.toLowerCase())],
  );
  return new Set(rows.map((r) => r.email));
}

// UC-07: creates the imported accounts in one transaction. people already
// have their hashed temporary passwords. ON CONFLICT DO NOTHING skips an
// email someone else registered a moment ago instead of failing them all,
// and RETURNING tells us which rows actually went in.
async function createMany(people) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const created = [];
    for (const p of people) {
      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, full_name, department, must_change_password)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (lower(email)) DO NOTHING
         RETURNING ${PUBLIC_COLUMNS}`,
        [p.email, p.passwordHash, p.fullName, p.department],
      );
      if (rows[0]) created.push(rows[0]);
    }
    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  findByEmail,
  findById,
  create,
  recordFailedLogin,
  resetFailedLogins,
  search,
  findActiveIds,
  listAll,
  update,
  findPasswordHash,
  setPassword,
  deleteSessions,
  existingEmails,
  createMany,
};
