const db = require('../db/pool');

// Columns that are safe to send to the browser. Never include password_hash here.
const PUBLIC_COLUMNS = 'id, email, full_name, department, system_role, status, created_at';

async function findByEmail(email) {
  const { rows } = await db.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  return rows[0] || null;
}

async function findById(id) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function create({ email, passwordHash, fullName, department = null, systemRole = 'standard' }) {
  const { rows } = await db.query(
    `INSERT INTO users (email, password_hash, full_name, department, system_role)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${PUBLIC_COLUMNS}`,
    [email.trim(), passwordHash, fullName, department, systemRole],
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

module.exports = {
  findByEmail,
  findById,
  create,
  recordFailedLogin,
  resetFailedLogins,
  search,
  findActiveIds,
};
