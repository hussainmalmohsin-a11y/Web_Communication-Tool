const config = require('../config');

function notFound(req, res) {
  res.status(404).json({ error: 'Not found.' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // express.json() errors carry the parser's own wording ("Unexpected token
  // ..."), which means nothing to a person. Say it plainly instead.
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request could not be read. Reload the page and try again.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'That is too large to send.' });
  }
  const status = err.status || 500;
  if (status >= 500 && !config.isTest) console.error(err);
  res.status(status).json({
    error: status >= 500 ? 'Something went wrong on our side.' : err.message,
  });
}

module.exports = { notFound, errorHandler };
