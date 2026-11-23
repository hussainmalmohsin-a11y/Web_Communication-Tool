const { pool, query } = require('../db/pool');

// One query for both the conversation list and a single conversation, so a
// new one has the same shape and the page can drop it into the list.
//
// unread_count (FR-MSG-06): messages from other people that arrived after
// I last read the conversation. My own messages never count as unread.
// members is left out for workspace channels, since the Members tab
// already lists those people and the channel could be large.
const SUMMARY_SQL = `
  SELECT c.id, c.type, c.title, c.workspace_id, c.created_at,
         w.archived AS workspace_archived,
         cm.last_read_at,
         (SELECT count(*)::int
            FROM messages m
           WHERE m.conversation_id = c.id
             AND m.sender_id <> $1
             AND m.deleted_at IS NULL
             AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)) AS unread_count,
         CASE WHEN c.type <> 'workspace' THEN
           (SELECT json_agg(json_build_object('id', u.id, 'full_name', u.full_name)
                            ORDER BY lower(u.full_name))
              FROM conversation_members x
              JOIN users u ON u.id = x.user_id
             WHERE x.conversation_id = c.id)
         END AS members,
         last.body AS last_message_body,
         last.created_at AS last_message_at
    FROM conversation_members cm
    JOIN conversations c ON c.id = cm.conversation_id
    LEFT JOIN workspaces w ON w.id = c.workspace_id
    LEFT JOIN LATERAL (
      SELECT CASE WHEN m.deleted_at IS NULL THEN left(m.body, 140) END AS body, m.created_at
        FROM messages m
       WHERE m.conversation_id = c.id
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT 1
    ) last ON true
   WHERE cm.user_id = $1
     AND ($2::int IS NULL OR c.id = $2)
   ORDER BY COALESCE(last.created_at, c.created_at) DESC, c.id DESC`;

// FR-MSG-06: my conversations, most recent activity first, with unread counts.
async function listForUser(userId) {
  const { rows } = await query(SUMMARY_SQL, [userId, null]);
  return rows;
}

async function getSummary(conversationId, userId) {
  const { rows } = await query(SUMMARY_SQL, [userId, conversationId]);
  return rows[0] || null;
}

// The conversation plus whether this user takes part in it.
// participant is null for outsiders, which is what the permission
// functions expect. Returns null if the conversation doesn't exist.
async function findForUser(conversationId, userId) {
  const { rows } = await query(
    `SELECT c.id, c.type, c.workspace_id,
            COALESCE(w.archived, false) AS workspace_archived,
            cm.user_id AS participant_id
       FROM conversations c
       LEFT JOIN workspaces w ON w.id = c.workspace_id
       LEFT JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2
      WHERE c.id = $1`,
    [conversationId, userId],
  );
  if (!rows[0]) return null;

  const { participant_id: participantId, ...conversation } = rows[0];
  return { conversation, participant: participantId ? { user_id: participantId } : null };
}

// FR-MSG-01: one direct conversation per pair of people. If it already
// exists, hand back that one. Returns { id, created }.
//
// Without a lock, two people messaging each other at the same moment would
// both find nothing and both create one. pg_advisory_xact_lock takes a lock
// on a pair of numbers (here the two user ids, smaller first so both sides
// pick the same pair). The second request waits, then finds the first one's
// conversation. The lock is released automatically at COMMIT or ROLLBACK.
async function findOrCreateDirect(userId, otherId) {
  const [a, b] = userId < otherId ? [userId, otherId] : [otherId, userId];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [a, b]);

    const { rows: existing } = await client.query(
      `SELECT c.id
         FROM conversations c
        WHERE c.type = 'direct'
          AND EXISTS (SELECT 1 FROM conversation_members WHERE conversation_id = c.id AND user_id = $1)
          AND EXISTS (SELECT 1 FROM conversation_members WHERE conversation_id = c.id AND user_id = $2)
        LIMIT 1`,
      [a, b],
    );
    if (existing[0]) {
      await client.query('COMMIT');
      return { id: existing[0].id, created: false };
    }

    const { rows } = await client.query(
      `INSERT INTO conversations (type, created_by) VALUES ('direct', $1) RETURNING id`,
      [userId],
    );
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)`,
      [rows[0].id, a, b],
    );

    await client.query('COMMIT');
    return { id: rows[0].id, created: true };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// FR-MSG-02: memberIds includes the creator.
async function createGroup(creatorId, memberIds, title) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO conversations (type, title, created_by) VALUES ('group', $1, $2) RETURNING id`,
      [title, creatorId],
    );
    // unnest turns the array into rows, so all members go in with one insert.
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id)
       SELECT $1, unnest($2::int[])`,
      [rows[0].id, memberIds],
    );

    await client.query('COMMIT');
    return rows[0].id;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Deleted messages keep their row but lose their text (FR-MSG-07), so
// the body is hidden here once, instead of in every caller.
// attachments (FR-FIL-01) comes back as a JSON list built inside the query,
// so one query returns each message with its files instead of one extra
// query per message.
const MESSAGE_COLUMNS = `
  m.id, m.conversation_id, m.sender_id, u.full_name AS sender_name,
  CASE WHEN m.deleted_at IS NULL THEN m.body END AS body,
  m.created_at, m.edited_at, m.deleted_at,
  CASE WHEN m.deleted_at IS NULL THEN
    COALESCE(
      (SELECT json_agg(json_build_object('id', a.id, 'filename', a.filename,
                                         'mime_type', a.mime_type, 'size_bytes', a.size_bytes)
                       ORDER BY a.id)
         FROM attachments a WHERE a.message_id = m.id),
      '[]'::json)
  ELSE '[]'::json END AS attachments`;

// Stores a message and links any files to it, all or nothing.
// Returns the message, or null if one of the files can't be attached.
//
// A file can be attached only if it is in this conversation's workspace,
// the sender uploaded it, and it isn't already on a task or another
// message. "message_id IS NULL" inside the UPDATE also stops two messages
// from claiming the same file at the same moment: the second one finds
// nothing left to update, and its whole insert is rolled back.
async function insertMessage(conversationId, senderId, body, attachmentIds = []) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: inserted } = await client.query(
      'INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1, $2, $3) RETURNING id',
      [conversationId, senderId, body],
    );
    const messageId = inserted[0].id;

    if (attachmentIds.length > 0) {
      const { rowCount } = await client.query(
        `UPDATE attachments SET message_id = $1
          WHERE id = ANY($2::int[])
            AND uploader_id = $3
            AND message_id IS NULL
            AND task_id IS NULL
            AND workspace_id = (SELECT workspace_id FROM conversations WHERE id = $4)`,
        [messageId, attachmentIds, senderId, conversationId],
      );
      if (rowCount !== attachmentIds.length) {
        await client.query('ROLLBACK');
        return null;
      }
    }

    const { rows } = await client.query(
      `SELECT ${MESSAGE_COLUMNS} FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = $1`,
      [messageId],
    );
    await client.query('COMMIT');
    return rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// FR-MSG-04 and FR-MSG-09: one page of history, always newest first.
//   before: older messages than this id (scrolling up through history)
//   after:  newer messages than this id (catching up after a reconnect)
// Returns { messages, hasMore }. We ask for one extra row to learn whether
// there's another page without running a second COUNT query.
//
// Paging uses the (created_at, id) pair of the cursor message instead of
// an offset. An offset shifts when new messages arrive and repeats rows;
// a cursor doesn't. The id breaks ties when two messages share a timestamp.
async function listMessages(conversationId, { before = null, after = null, limit }) {
  // The SQL pieces below are fixed strings picked by code, never text
  // from the request. The ids themselves still go in as parameters.
  const params = [conversationId];
  let cursor = '';
  let order = 'DESC';
  if (before || after) {
    params.push(before || after);
    const op = before ? '<' : '>';
    cursor = `AND (m.created_at, m.id) ${op}
                  (SELECT created_at, id FROM messages WHERE id = $2 AND conversation_id = $1)`;
    // For "after", take the oldest messages past the cursor so a long gap
    // fills in order. The client asks again with the newest id while hasMore is true.
    if (after) order = 'ASC';
  }
  params.push(limit + 1);

  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS}
       FROM messages m
       JOIN users u ON u.id = m.sender_id
      WHERE m.conversation_id = $1
        ${cursor}
      ORDER BY m.created_at ${order}, m.id ${order}
      LIMIT $${params.length}`,
    params,
  );

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (order === 'ASC') page.reverse();
  return { messages: page, hasMore };
}

// The bits of a message the edit and delete rules need.
async function findMessage(id) {
  const { rows } = await query(
    `SELECT m.id, m.conversation_id, m.sender_id, m.deleted_at,
            EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id) AS has_files
       FROM messages m WHERE m.id = $1`,
    [id],
  );
  return rows[0] || null;
}

async function readMessage(id) {
  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS} FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = $1`,
    [id],
  );
  return rows[0];
}

// FR-MSG-07: edit keeps a mark that it changed.
async function editMessage(id, body) {
  await query('UPDATE messages SET body = $2, edited_at = now() WHERE id = $1', [id, body]);
  return readMessage(id);
}

// FR-MSG-07: the row stays (so the conversation still makes sense) but the
// text and files are hidden from everyone by MESSAGE_COLUMNS.
async function deleteMessage(id) {
  await query('UPDATE messages SET deleted_at = now() WHERE id = $1', [id]);
  return readMessage(id);
}

// conversation:read. Everything up to now counts as read.
async function markRead(conversationId, userId) {
  await query(
    'UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2',
    [conversationId, userId],
  );
}

// Socket.IO rooms this user should be in when they connect (section 4.5).
async function roomsForUser(userId) {
  const { rows } = await query(
    `SELECT 'conversation:' || conversation_id AS room FROM conversation_members WHERE user_id = $1
     UNION ALL
     SELECT 'workspace:' || workspace_id FROM workspace_members WHERE user_id = $1`,
    [userId],
  );
  return rows.map((r) => r.room);
}

module.exports = {
  listForUser,
  getSummary,
  findForUser,
  findOrCreateDirect,
  createGroup,
  insertMessage,
  listMessages,
  markRead,
  roomsForUser,
  findMessage,
  editMessage,
  deleteMessage,
};
