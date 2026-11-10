const config = require('../config');
const { validatePassword } = require('../auth/passwords');

// Not a full RFC check. Just enough to catch typos like a missing @ or dot.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailDomain(email) {
  return email.split('@').pop().toLowerCase();
}

function validateSignup(body) {
  const errors = {};
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const department = typeof body?.department === 'string' ? body.department.trim() : '';
  const password = body?.password;

  if (!fullName) errors.fullName = 'Full name is required.';
  else if (fullName.length > 100) errors.fullName = 'Full name must be 100 characters or less.';

  if (!email) errors.email = 'Email is required.';
  else if (email.length > 254 || !EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address.';
  else if (
    config.allowedEmailDomains.length > 0 &&
    !config.allowedEmailDomains.includes(emailDomain(email))
  ) {
    errors.email = `Use your ${config.allowedEmailDomains.map((d) => `@${d}`).join(' or ')} email.`;
  }

  if (department.length > 100) errors.department = 'Department must be 100 characters or less.';

  const passwordError = validatePassword(password);
  if (passwordError) errors.password = passwordError;

  return {
    errors: Object.keys(errors).length ? errors : null,
    // Only these fields are used. Anything else in the body (like system_role) is ignored.
    values: { fullName, email, department: department || null, password },
  };
}

module.exports = { validateSignup };
