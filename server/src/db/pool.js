const { Pool, types } = require('pg');
const config = require('../config');

// A DATE column (like tasks.due_date) has no time or time zone. By default
// pg turns it into a JavaScript Date at local midnight, which then prints
// as the day before for anyone west of UTC. Keep it as the plain
// 'YYYY-MM-DD' text instead. 1082 is Postgres's internal id for DATE.
types.setTypeParser(1082, (value) => value);

const pool = new Pool({
  connectionString: config.databaseUrl,
  // Render's managed Postgres needs SSL from outside its network; local doesn't.
  ssl: config.isProduction ? { rejectUnauthorized: false } : false,
});

module.exports = {
  pool,
  query: (text, params) => pool.query(text, params),
};
