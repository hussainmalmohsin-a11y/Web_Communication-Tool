const passport = require('passport');
const { Strategy: LocalStrategy } = require('passport-local');
const config = require('../config');
const users = require('../users/userRepo');
const { checkPassword } = require('./passwords');

// Same message for "no such user" and "wrong password" so nobody can
// use the login form to find out which emails have accounts.
const BAD_LOGIN = 'Incorrect email or password.';

passport.use(
  new LocalStrategy({ usernameField: 'email' }, async (email, password, done) => {
    try {
      const user = await users.findByEmail(email);
      if (!user || user.status !== 'active') {
        return done(null, false, { message: BAD_LOGIN });
      }

      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        return done(null, false, {
          message: 'Too many failed attempts. Try again in 15 minutes.',
          locked: true,
        });
      }

      const ok = await checkPassword(password, user.password_hash);
      if (!ok) {
        await users.recordFailedLogin(user.id, config.maxFailedLogins, config.lockoutMs);
        return done(null, false, { message: BAD_LOGIN });
      }

      await users.resetFailedLogins(user.id);
      return done(null, { id: user.id });
    } catch (err) {
      return done(err);
    }
  }),
);

// Only the user id goes into the session. The full record is loaded per request.
passport.serializeUser((user, done) => done(null, user.id));

passport.deserializeUser(async (id, done) => {
  try {
    const user = await users.findById(id);
    if (!user || user.status !== 'active') return done(null, false);
    return done(null, user);
  } catch (err) {
    return done(err);
  }
});

module.exports = passport;
