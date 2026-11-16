// Turns "12" into 12. Anything that isn't a positive whole number gives null.
// Shared by every route that takes an id from the URL or the body.
function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

module.exports = { parseId };
