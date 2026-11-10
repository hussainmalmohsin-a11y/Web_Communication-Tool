-- Initial schema. Matches section 4.3 of the requirements and design doc.

CREATE TABLE users (
  id             SERIAL PRIMARY KEY,
  email          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  full_name      TEXT NOT NULL,
  department     TEXT,
  system_role    TEXT NOT NULL DEFAULT 'standard' CHECK (system_role IN ('admin', 'standard')),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated')),
  failed_logins  INTEGER NOT NULL DEFAULT 0,
  locked_until   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- emails are compared case-insensitively
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE workspaces (
  id           SERIAL PRIMARY KEY,
  name         TEXT NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('department', 'committee')),
  description  TEXT,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  archived     BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX workspaces_name_key ON workspaces (lower(name));

CREATE TABLE workspace_members (
  workspace_id  INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  joined_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);

CREATE TABLE conversations (
  id            SERIAL PRIMARY KEY,
  type          TEXT NOT NULL CHECK (type IN ('direct', 'group', 'workspace')),
  workspace_id  INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
  title         TEXT,
  created_by    INTEGER NOT NULL REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((type = 'workspace') = (workspace_id IS NOT NULL))
);
-- one channel per workspace
CREATE UNIQUE INDEX conversations_workspace_key ON conversations (workspace_id) WHERE type = 'workspace';

CREATE TABLE conversation_members (
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  last_read_at     TIMESTAMPTZ,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conversation_members_user_idx ON conversation_members (user_id);

CREATE TABLE messages (
  id               SERIAL PRIMARY KEY,
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        INTEGER NOT NULL REFERENCES users(id),
  body             TEXT NOT NULL,
  payload          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at        TIMESTAMPTZ,
  deleted_at       TIMESTAMPTZ
);
CREATE INDEX messages_conversation_created_idx ON messages (conversation_id, created_at DESC);

CREATE TABLE tasks (
  id            SERIAL PRIMARY KEY,
  workspace_id  INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  description   TEXT,
  status        TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'in_review', 'done')),
  priority      TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  assignee_id   INTEGER REFERENCES users(id),
  due_date      DATE,
  created_by    INTEGER NOT NULL REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tasks_workspace_idx ON tasks (workspace_id);
CREATE INDEX tasks_assignee_idx ON tasks (assignee_id);

CREATE TABLE attachments (
  id            SERIAL PRIMARY KEY,
  workspace_id  INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  uploader_id   INTEGER NOT NULL REFERENCES users(id),
  task_id       INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  message_id    INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  filename      TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  storage_key   TEXT NOT NULL UNIQUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX attachments_workspace_idx ON attachments (workspace_id);

-- used by connect-pg-simple to store login sessions
CREATE TABLE session (
  sid     VARCHAR NOT NULL PRIMARY KEY,
  sess    JSON NOT NULL,
  expire  TIMESTAMP(6) NOT NULL
);
CREATE INDEX session_expire_idx ON session (expire);
