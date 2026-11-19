const config = require('../config');
const { validatePassword } = require('../auth/passwords');

// Not a full RFC check. Just enough to catch typos like a missing @ or dot.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailDomain(email) {
  return email.split('@').pop().toLowerCase();
}

// One check per field, shared by sign up, admin create and edit, the CSV
// import, and the profile form. Each returns an error message or null.
function checkFullName(fullName) {
  if (!fullName) return 'Full name is required.';
  if (fullName.length > 100) return 'Full name must be 100 characters or less.';
  return null;
}

function checkEmail(email) {
  if (!email) return 'Email is required.';
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return 'Enter a valid email address.';
  if (config.allowedEmailDomains.length > 0 && !config.allowedEmailDomains.includes(emailDomain(email))) {
    return `Use a ${config.allowedEmailDomains.map((d) => `@${d}`).join(' or ')} email.`;
  }
  return null;
}

function checkDepartment(department) {
  return department.length > 100 ? 'Department must be 100 characters or less.' : null;
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function validateSignup(body) {
  const errors = {};
  const fullName = text(body?.fullName);
  const email = text(body?.email);
  const department = text(body?.department);
  const password = body?.password;

  if (checkFullName(fullName)) errors.fullName = checkFullName(fullName);
  if (checkEmail(email)) errors.email = checkEmail(email);
  if (checkDepartment(department)) errors.department = checkDepartment(department);

  const passwordError = validatePassword(password);
  if (passwordError) errors.password = passwordError;

  return {
    errors: Object.keys(errors).length ? errors : null,
    // Only these fields are used. Anything else in the body (like system_role) is ignored.
    values: { fullName, email, department: department || null, password },
  };
}

const ROLES = ['admin', 'standard'];
const STATUSES = ['active', 'deactivated'];

// Admin create (all fields required except department) and edits (only
// the fields sent). allowed limits which fields count, so a person editing
// their own profile can't slip in systemRole or status (FR-USR-03).
function validateUserFields(body, { partial, allowed }) {
  const input = body && typeof body === 'object' ? body : {};
  const errors = {};
  const changes = {};
  const wants = (key) => allowed.includes(key) && (!partial || key in input);

  if (wants('fullName')) {
    const value = text(input.fullName);
    if (checkFullName(value)) errors.fullName = checkFullName(value);
    else changes.fullName = value;
  }
  if (wants('email')) {
    const value = text(input.email);
    if (checkEmail(value)) errors.email = checkEmail(value);
    else changes.email = value;
  }
  if (wants('department')) {
    const value = text(input.department);
    if (checkDepartment(value)) errors.department = checkDepartment(value);
    else changes.department = value || null;
  }
  if (wants('systemRole')) {
    const value = input.systemRole ?? (partial ? undefined : 'standard');
    if (!ROLES.includes(value)) errors.systemRole = 'Pick admin or standard.';
    else changes.systemRole = value;
  }
  if (wants('status') && partial) {
    if (!STATUSES.includes(input.status)) errors.status = 'Pick active or deactivated.';
    else changes.status = input.status;
  }

  return { errors: Object.keys(errors).length ? errors : null, changes };
}

module.exports = { validateSignup, validateUserFields, checkFullName, checkEmail, checkDepartment };
