// Turns "12" into 12. Anything that isn't a positive whole number gives null.
// Shared by every route that takes an id from the URL or the body.
// Ids are Postgres SERIAL (32-bit), so a bigger number can't exist and
// would make the query itself fail with a 500.
const MAX_ID = 2147483647;

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= MAX_ID ? id : null;
}

module.exports = { parseId };
