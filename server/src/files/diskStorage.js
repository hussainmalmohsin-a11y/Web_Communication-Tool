const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const config = require('../config');

// Where file contents live. On Render this is the persistent disk.
// Everything else (name, size, who uploaded it) is in the attachments table.
// Kept in one small module so moving to object storage later only means
// rewriting these three functions.

// A random key per file (section 4.6), never the uploaded name, so names
// can't collide or point outside the folder.
function newKey() {
  return crypto.randomUUID();
}

function fullPath(key) {
  return path.join(config.uploadDir, key);
}

async function save(key, buffer) {
  await fs.mkdir(config.uploadDir, { recursive: true });
  // 'wx' fails instead of overwriting if the key somehow already exists.
  await fs.writeFile(fullPath(key), buffer, { flag: 'wx' });
}

async function remove(key) {
  try {
    await fs.unlink(fullPath(key));
  } catch (err) {
    // Already gone is fine. Anything else is a real problem.
    if (err.code !== 'ENOENT') throw err;
  }
}

module.exports = { newKey, fullPath, save, remove };
