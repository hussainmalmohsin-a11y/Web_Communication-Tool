const bcrypt = require('bcryptjs');
const config = require('../config');

// bcrypt only looks at the first 72 bytes and silently ignores the rest,
// so longer passwords get rejected instead of quietly cut short.
const MAX_PASSWORD_BYTES = 72;

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < config.passwordMinLength) {
    return `Password must be at least ${config.passwordMinLength} characters.`;
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return 'Password is too long. Keep it under 72 characters.';
  }
  return null;
}

const hashPassword = (password) => bcrypt.hash(password, config.bcryptRounds);
const checkPassword = (password, hash) => bcrypt.compare(password, hash);

module.exports = { validatePassword, hashPassword, checkPassword };
