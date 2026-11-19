const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { requireAuth } = require('../middleware/requireAuth');
const { canUseFiles, canPostInWorkspace, canDeleteFile } = require('../permissions');
const { parseId } = require('../utils/parseId');
const { loadWorkspace } = require('../workspaces/loadWorkspace');
const workspaces = require('../workspaces/workspaceRepo');
const { checkFile, cleanFilename } = require('./fileTypes');
const storage = require('./diskStorage');
const files = require('./fileRepo');

// Paths from section 4.4:
//   /api/workspaces/:id/files   upload and list
//   /api/files/:id              download and delete
const workspaceFileRoutes = express.Router({ mergeParams: true });
const fileRoutes = express.Router();
workspaceFileRoutes.use(requireAuth);
fileRoutes.use(requireAuth);

const NOT_FOUND = { error: 'File not found.' };
const ARCHIVED = 'This workspace is archived, so its files cannot be changed.';

// NFR-SEC-04: uploads are rate limited, like login.
const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: config.isTest ? 1000 : 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many uploads in a short time. Try again in a few minutes.' },
});

// multer reads multipart/form-data, the format browsers use to send files.
// memoryStorage keeps the upload in memory (at most 10 MB) so we can check
// its first bytes before anything is written to disk.
const readUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxFileBytes, files: 1, fields: 5 },
  defParamCharset: 'utf8', // keep accented file names readable
}).single('file');

function receiveFile(req, res) {
  return new Promise((resolve) => {
    readUpload(req, res, (err) => resolve(err));
  });
}

// POST /api/workspaces/:id/files   multipart: file, taskId (optional)
workspaceFileRoutes.post('/', uploadLimiter, async (req, res, next) => {
  try {
    // Check access before reading the upload, so outsiders can't make the
    // server buffer 10 MB just to be told no.
    const found = await loadWorkspace(req);
    if (!found || !canUseFiles(req.user, found.membership)) {
      return res.status(404).json({ error: 'Workspace not found.' });
    }
    const { workspace, membership } = found;
    if (!canPostInWorkspace(req.user, membership, workspace)) return res.status(403).json({ error: ARCHIVED });

    const uploadError = await receiveFile(req, res);
    if (uploadError?.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Files can be up to 10 MB. This one is bigger.' });
    }
    if (uploadError) return res.status(400).json({ error: 'The upload could not be read. Try again.' });
    if (!req.file || req.file.size === 0) return res.status(400).json({ error: 'Choose a file to upload.' });

    const filename = cleanFilename(req.file.originalname);
    const { mime, error } = checkFile(filename, req.file.buffer);
    if (error) return res.status(400).json({ error });

    // FR-FIL-01: optionally attached to a task in this same workspace.
    let taskId = null;
    if (req.body.taskId) {
      taskId = parseId(req.body.taskId);
      if (!taskId || !(await files.taskInWorkspace(taskId, workspace.id))) {
        return res.status(400).json({ error: 'That task is not in this workspace.' });
      }
    }

    const storageKey = storage.newKey();
    await storage.save(storageKey, req.file.buffer);
    try {
      const file = await files.create({
        workspaceId: workspace.id,
        taskId,
        uploaderId: req.user.id,
        filename,
        mimeType: mime,
        sizeBytes: req.file.size,
        storageKey,
      });
      return res.status(201).json({ file });
    } catch (err) {
      // Don't leave an orphan file on disk if the database step failed.
      await storage.remove(storageKey);
      throw err;
    }
  } catch (err) {
    return next(err);
  }
});

// GET /api/workspaces/:id/files?taskId=   FR-FIL-05
workspaceFileRoutes.get('/', async (req, res, next) => {
  try {
    const found = await loadWorkspace(req);
    if (!found || !canUseFiles(req.user, found.membership)) {
      return res.status(404).json({ error: 'Workspace not found.' });
    }
    const taskId = req.query.taskId ? parseId(req.query.taskId) : null;
    return res.json({ files: await files.listForWorkspace(found.workspace.id, taskId) });
  } catch (err) {
    return next(err);
  }
});

// Loads a file and the caller's membership in its workspace.
// Non-members get null, so they get the same 404 as a file that doesn't exist.
async function loadFile(req) {
  const id = parseId(req.params.id);
  const file = id ? await files.findById(id) : null;
  if (!file) return null;
  const membership = await workspaces.getMembership(file.workspace_id, req.user.id);
  if (!canUseFiles(req.user, membership)) return null;
  return { file, membership };
}

// GET /api/files/:id   FR-FIL-03
// The membership check runs on every download, then the server sends the
// file itself, so a copied link is useless to anyone outside the workspace.
fileRoutes.get('/:id', async (req, res, next) => {
  try {
    const found = await loadFile(req);
    if (!found) return res.status(404).json(NOT_FOUND);
    const { file } = found;

    // res.download sets Content-Disposition: attachment, which makes the
    // browser save the file instead of opening it inside our site.
    // "private, no-cache" lets the browser keep a copy but makes it ask us
    // (and so re-check membership) before using it again.
    return res.download(
      storage.fullPath(file.storage_key),
      file.filename,
      { headers: { 'Content-Type': file.mime_type, 'Cache-Control': 'private, no-cache' } },
      (err) => {
        if (!err) return;
        if (err.code === 'ENOENT' && !res.headersSent) {
          res.status(404).json({ error: 'This file is missing from storage.' });
        } else if (!res.headersSent) {
          next(err);
        }
      },
    );
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/files/:id   FR-FIL-04
fileRoutes.delete('/:id', async (req, res, next) => {
  try {
    const found = await loadFile(req);
    if (!found) return res.status(404).json(NOT_FOUND);
    const { file, membership } = found;

    if (!canDeleteFile(req.user, file, membership, { archived: file.workspace_archived })) {
      return res.status(403).json({
        error: file.workspace_archived ? ARCHIVED : 'Only the person who uploaded this file or a workspace owner can delete it.',
      });
    }

    // Row first, then the file. If removing the file fails we're left with
    // an unused file on disk, which is harmless. The other order could leave
    // a row pointing at nothing.
    await files.remove(file.id);
    await storage.remove(file.storage_key);
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

module.exports = { workspaceFileRoutes, fileRoutes };
