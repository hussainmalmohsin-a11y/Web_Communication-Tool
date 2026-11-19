const { parse } = require('csv-parse/sync');
const { checkFullName, checkEmail, checkDepartment } = require('./validation');
const { generateTempPassword, hashTempPassword } = require('../auth/passwords');
const users = require('./userRepo');

// UC-07 / FR-USR-04: import users from CSV, report every row that failed,
// and create the valid ones. Kept out of the route file because it's
// business logic, and so it can be tested on its own.

const MAX_ROWS = 500; // NFR-CAP-01 expects about 200 users in total
const NAME_HEADERS = ['name', 'full name', 'full_name'];

// Reads the CSV into { header, rows } where each row keeps its line
// number for the report. We map columns ourselves from the header row
// instead of using csv-parse's "columns" option, which keeps user-chosen
// header text from ever becoming object keys.
function readCsv(text) {
  let records;
  try {
    records = parse(text, {
      bom: true, // Excel adds an invisible marker at the start of the file
      trim: true,
      skip_empty_lines: true,
      relax_column_count: true, // a short row becomes a row error, not a failed file
      info: true, // gives each row its line number
    });
  } catch (err) {
    return { error: `The file could not be read as CSV. ${err.message}` };
  }
  if (records.length === 0) return { error: 'The file is empty.' };

  const header = records[0].record.map((h) => h.toLowerCase());
  const col = {
    name: header.findIndex((h) => NAME_HEADERS.includes(h)),
    email: header.indexOf('email'),
    department: header.indexOf('department'),
  };
  if (col.name === -1 || col.email === -1) {
    return { error: 'The first row must name the columns: name, email, and (optionally) department.' };
  }

  const rows = records.slice(1).map(({ record, info }) => ({
    line: info.lines,
    fullName: record[col.name] ?? '',
    email: record[col.email] ?? '',
    department: col.department === -1 ? '' : (record[col.department] ?? ''),
  }));
  if (rows.length === 0) return { error: 'The file has a header row but no people in it.' };
  if (rows.length > MAX_ROWS) return { error: `Import up to ${MAX_ROWS} people at a time.` };
  return { rows };
}

async function importUsers(text) {
  const { error, rows } = readCsv(text);
  if (error) return { error };

  const taken = await users.existingEmails(rows.map((r) => r.email).filter(Boolean));
  const seen = new Set(); // emails earlier in this same file
  const failed = [];
  const valid = [];

  for (const row of rows) {
    const errors = [checkFullName(row.fullName), checkEmail(row.email), checkDepartment(row.department)].filter(
      Boolean,
    );
    const key = row.email.toLowerCase();
    if (row.email && !errors.length) {
      if (seen.has(key)) errors.push('This email appears earlier in the file.');
      else if (taken.has(key)) errors.push('An account with this email already exists.');
    }
    seen.add(key);

    if (errors.length) failed.push({ line: row.line, name: row.fullName, email: row.email, errors });
    else valid.push(row);
  }

  // Each new account gets its own temporary password (FR-AUTH-08).
  const prepared = await Promise.all(
    valid.map(async (row) => {
      const temporaryPassword = generateTempPassword();
      return { ...row, department: row.department || null, temporaryPassword, passwordHash: await hashTempPassword(temporaryPassword) };
    }),
  );

  const createdUsers = await users.createMany(prepared);
  const byEmail = new Map(createdUsers.map((u) => [u.email.toLowerCase(), u]));

  const created = [];
  for (const row of prepared) {
    const user = byEmail.get(row.email.toLowerCase());
    if (user) created.push({ line: row.line, user, temporaryPassword: row.temporaryPassword });
    // Someone registered this email between our check and the insert.
    else failed.push({ line: row.line, name: row.fullName, email: row.email, errors: ['An account with this email already exists.'] });
  }

  failed.sort((a, b) => a.line - b.line);
  return { created, failed };
}

module.exports = { importUsers, readCsv };
