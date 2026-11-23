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

    // Section 4.8: demo messages and tasks too. Each block only runs when
    // there's nothing there yet, so running the seed twice adds nothing.
    const jordan = owner;
    const sam = ids['sam.patel@example.edu'];
    const riley = ids['riley.chen@example.edu'];
    const channel = conv[0].id;

    const { rows: channelMessages } = await client.query(
      'SELECT 1 FROM messages WHERE conversation_id = $1 LIMIT 1',
      [channel],
    );
    if (channelMessages.length === 0) {
      const chat = [
        [jordan, 'Welcome to the committee space. Agendas and minutes will go here from now on.'],
        [sam, 'Thanks. Should we move the catalog review to the second week of the month?'],
        [riley, 'Works for me. I can draft the new course descriptions before then.'],
        [jordan, "Great, I added tasks for both on the Board. Let's check in Thursday."],
      ];
      for (const [i, [sender, body]] of chat.entries()) {
        await client.query(
          `INSERT INTO messages (conversation_id, sender_id, body, created_at)
           VALUES ($1, $2, $3, now() - ($4 || ' minutes')::interval)`,
          [channel, sender, body, String((chat.length - i) * 20)],
        );
      }
    }

    const { rows: existingTasks } = await client.query('SELECT 1 FROM tasks WHERE workspace_id = $1 LIMIT 1', [
      workspaceId,
    ]);
    if (existingTasks.length === 0) {
      // Due dates relative to today, so the demo always has one overdue,
      // one due soon, and one later.
      const tasks = [
        ['Collect fall syllabi', 'todo', 'medium', sam, -3],
        ['Draft new course descriptions', 'in_progress', 'high', riley, 5],
        ['Review catalog changes', 'in_review', 'medium', jordan, 10],
        ['Book a room for the review meeting', 'done', 'low', null, null],
      ];
      for (const [title, status, priority, assignee, days] of tasks) {
        await client.query(
          `INSERT INTO tasks (workspace_id, title, status, priority, assignee_id, due_date, created_by)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $6::int IS NULL THEN NULL ELSE current_date + $6::int END, $7)`,
          [workspaceId, title, status, priority, assignee, days, jordan],
        );
      }
    }

    // One direct conversation, reusing it if the seed ran before.
    const { rows: dm } = await client.query(
      `SELECT c.id FROM conversations c
        WHERE c.type = 'direct'
          AND EXISTS (SELECT 1 FROM conversation_members WHERE conversation_id = c.id AND user_id = $1)
          AND EXISTS (SELECT 1 FROM conversation_members WHERE conversation_id = c.id AND user_id = $2)`,
      [jordan, sam],
    );
    if (dm.length === 0) {
      const { rows: made } = await client.query(
        "INSERT INTO conversations (type, created_by) VALUES ('direct', $1) RETURNING id",
        [jordan],
      );
      await client.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)', [
        made[0].id,
        jordan,
        sam,
      ]);
      await client.query(
        `INSERT INTO messages (conversation_id, sender_id, body, created_at)
         VALUES ($1, $2, 'Do you have 10 minutes tomorrow to go over the syllabus list?', now() - interval '2 hours'),
                ($1, $3, 'Sure, how about 2pm?', now() - interval '1 hour')`,
        [made[0].id, jordan, sam],
      );
    }

    await client.query('COMMIT');
    console.log(`seeded ${DEMO_USERS.length} users, 1 workspace, demo tasks, and demo messages`);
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
