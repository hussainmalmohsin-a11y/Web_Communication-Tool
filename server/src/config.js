require('dotenv').config();
const os = require('os');
const path = require('path');

const env = process.env.NODE_ENV || 'development';
const isTest = env === 'test';

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy server/.env.example to server/.env and fill it in.`);
  }
  return value;
}

module.exports = {
  env,
  isProduction: env === 'production',
  isTest,
  port: Number(process.env.PORT) || 4000,
  databaseUrl: isTest ? required('TEST_DATABASE_URL') : required('DATABASE_URL'),
  sessionSecret: required('SESSION_SECRET'),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',

  // Comma separated, e.g. "rmu.edu". Empty means anyone can sign up.
  allowedEmailDomains: (process.env.ALLOWED_EMAIL_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean),

  // FR-AUTH-03, 04, 05
  passwordMinLength: 10,
  sessionIdleMs: 8 * 60 * 60 * 1000,
  maxFailedLogins: 5,
  lockoutMs: 15 * 60 * 1000,
  bcryptRounds: isTest ? 4 : 12,
  // Temporary passwords are long random strings, not something a person
  // picked, so a slow hash adds nothing. A lower cost keeps a 200 row CSV
  // import to a few seconds instead of nearly a minute. The person's own
  // password replaces it at first login and gets the full cost above.
  tempPasswordBcryptRounds: isTest ? 4 : 8,

  // FR-MSG-02. The SRS says 25 until the supervisor confirms a number.
  maxGroupSize: 25,
  // Not set by the SRS. Long notes belong in a file (FR-FIL-01).
  maxMessageLength: 4000,
  // FR-MSG-04
  messagePageSize: 50,

  // Where uploaded files are kept. On Render this points at the mounted
  // persistent disk (the normal disk is wiped on every deploy). Tests use
  // a temp folder so they never touch real uploads.
  uploadDir: isTest
    ? path.join(os.tmpdir(), 'facultyhub-test-uploads')
    : process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'),
  // FR-FIL-02
  maxFileBytes: 10 * 1024 * 1024,
  // Files one chat message can carry. Not set by the SRS.
  maxAttachmentsPerMessage: 5,
};
