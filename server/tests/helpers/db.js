const { pool } = require('../../src/db/pool');
const { migrate } = require('../../src/db/migrate');
const users = require('../../src/users/userRepo');
const { hashPassword } = require('../../src/auth/passwords');

async function resetDb() {
  await migrate({ quiet: true });
  await pool.query(`
    TRUNCATE attachments, tasks, messages, conversation_members, conversations,
             workspace_members, workspaces, users, session
    RESTART IDENTITY CASCADE
  `);
}

async function makeUser(overrides = {}) {
  const password = overrides.password || 'correct-horse-battery';
  const user = await users.create({
    email: overrides.email || 'test.user@example.edu',
    passwordHash: await hashPassword(password),
    fullName: overrides.fullName || 'Test User',
    systemRole: overrides.systemRole || 'standard',
  });
  return { ...user, password };
}

module.exports = { pool, resetDb, makeUser };
