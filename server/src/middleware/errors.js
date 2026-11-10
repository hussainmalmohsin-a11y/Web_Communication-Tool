const config = require('../config');

function notFound(req, res) {
  res.status(404).json({ error: 'Not found.' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const status = err.status || 500;
  if (status >= 500 && !config.isTest) console.error(err);
  res.status(status).json({
    error: status >= 500 ? 'Something went wrong on our side.' : err.message,
  });
}

module.exports = { notFound, errorHandler };
