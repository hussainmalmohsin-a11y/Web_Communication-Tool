const { query } = require('../db/pool');

// FR-FIL-05: name, size, uploader, and date, plus the task it's attached to.
// storage_key stays on the server and is never sent to the browser.
const FILE_COLUMNS = `
  f.id, f.workspace_id, f.task_id, t.title AS task_title, f.message_id, f.filename, f.mime_type,
  f.size_bytes, f.uploader_id, u.full_name AS uploader_name, f.created_at`;

const FILE_JOINS = `
  JOIN users u ON u.id = f.uploader_id
  LEFT JOIN tasks t ON t.id = f.task_id`;

async function create({ workspaceId, taskId, uploaderId, filename, mimeType, sizeBytes, storageKey }) {
  const { rows } = await query(
    `WITH f AS (
       INSERT INTO attachments (workspace_id, task_id, uploader_id, filename, mime_type, size_bytes, storage_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *
     )
     SELECT ${FILE_COLUMNS} FROM f ${FILE_JOINS}`,
    [workspaceId, taskId, uploaderId, filename, mimeType, sizeBytes, storageKey],
  );
  return rows[0];
}

// Newest first. taskId narrows it to one task's attachments.
async function listForWorkspace(workspaceId, taskId = null) {
  const { rows } = await query(
    `SELECT ${FILE_COLUMNS} FROM attachments f ${FILE_JOINS}
      WHERE f.workspace_id = $1 AND ($2::int IS NULL OR f.task_id = $2)
      ORDER BY f.created_at DESC, f.id DESC`,
    [workspaceId, taskId],
  );
  return rows;
}

// Includes storage_key and the workspace's archived flag, for the
// download and delete routes only.
async function findById(id) {
  const { rows } = await query(
    `SELECT ${FILE_COLUMNS}, f.storage_key, w.archived AS workspace_archived
       FROM attachments f ${FILE_JOINS}
       JOIN workspaces w ON w.id = f.workspace_id
      WHERE f.id = $1`,
    [id],
  );
  return rows[0] || null;
}

async function remove(id) {
  await query('DELETE FROM attachments WHERE id = $1', [id]);
}

// Used to check a taskId from the upload form belongs to this workspace.
async function taskInWorkspace(taskId, workspaceId) {
  const { rows } = await query('SELECT 1 FROM tasks WHERE id = $1 AND workspace_id = $2', [taskId, workspaceId]);
  return rows.length === 1;
}

module.exports = { create, listForWorkspace, findById, remove, taskInWorkspace };
