const crypto = require('crypto');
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

// FR-AUTH-08. Letters and digits that are hard to mix up when someone
// reads the password aloud or copies it by hand (no 0/O, 1/l/I).
const TEMP_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TEMP_LENGTH = 12; // about 70 bits of randomness

function generateTempPassword() {
  // crypto, not Math.random: Math.random is predictable and not meant for secrets.
  // randomInt picks evenly, so no character is more likely than another.
  let out = '';
  for (let i = 0; i < TEMP_LENGTH; i += 1) {
    out += TEMP_ALPHABET[crypto.randomInt(TEMP_ALPHABET.length)];
  }
  return out;
}

const hashTempPassword = (password) => bcrypt.hash(password, config.tempPasswordBcryptRounds);

module.exports = { validatePassword, hashPassword, checkPassword, generateTempPassword, hashTempPassword };
