const bcrypt = require('bcryptjs');
const config = require('../config');

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < config.passwordMinLength) {
    return `Password must be at least ${config.passwordMinLength} characters.`;
  }
  return null;
}

const hashPassword = (password) => bcrypt.hash(password, config.bcryptRounds);
const checkPassword = (password, hash) => bcrypt.compare(password, hash);

module.exports = { validatePassword, hashPassword, checkPassword };
