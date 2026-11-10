// Fills the database with made-up demo data. Safe to run more than once.
// Never put real faculty data in here.

const { pool } = require('./pool');
const { migrate } = require('./migrate');
const { hashPassword } = require('../auth/passwords');

const DEMO_USERS = [
  { email: 'admin@example.edu', fullName: 'Demo Admin', department: 'Engineering', role: 'admin' },
  { email: 'jordan.lee@example.edu', fullName: 'Jordan Lee', department: 'Engineering', role: 'standard' },
  { email: 'sam.patel@example.edu', fullName: 'Sam Patel', department: 'Mathematics', role: 'standard' },
  { email: 'riley.chen@example.edu', fullName: 'Riley Chen', department: 'Engineering', role: 'standard' },
];

async function seed() {
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.length < 10) {
    throw new Error('Set SEED_ADMIN_PASSWORD in server/.env (10+ characters). All demo users get this password.');
  }

  await migrate({ quiet: true });
  const hash = await hashPassword(password);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const ids = {};
    for (const u of DEMO_USERS) {
      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, full_name, department, system_role)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (lower(email)) DO UPDATE SET full_name = EXCLUDED.full_name
         RETURNING id`,
        [u.email, hash, u.fullName, u.department, u.role],
      );
      ids[u.email] = rows[0].id;
    }

    const owner = ids['jordan.lee@example.edu'];
    const { rows: ws } = await client.query(
      `INSERT INTO workspaces (name, type, description, created_by)
       VALUES ('Curriculum Committee', 'committee', 'Course changes and catalog review', $1)
       ON CONFLICT (lower(name)) DO UPDATE SET description = EXCLUDED.description
       RETURNING id`,
      [owner],
    );
    const workspaceId = ws[0].id;

    const members = [
      [owner, 'owner'],
      [ids['sam.patel@example.edu'], 'member'],
      [ids['riley.chen@example.edu'], 'member'],
    ];
    for (const [userId, role] of members) {
      await client.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [workspaceId, userId, role],
      );
    }

    // FR-WS-05: every workspace gets a channel
    const { rows: conv } = await client.query(
      `INSERT INTO conversations (type, workspace_id, title, created_by)
       VALUES ('workspace', $1, 'Curriculum Committee', $2)
       ON CONFLICT (workspace_id) WHERE type = 'workspace' DO UPDATE SET title = EXCLUDED.title
       RETURNING id`,
      [workspaceId, owner],
    );
    for (const [userId] of members) {
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [conv[0].id, userId],
      );
    }

    await client.query('COMMIT');
    console.log(`seeded ${DEMO_USERS.length} users and 1 workspace`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
