-- FR-AUTH-08: a temporary password works once. Accounts made or reset by an
-- admin get this flag, and the person must pick their own password before
-- they can use the rest of the app.
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false;
