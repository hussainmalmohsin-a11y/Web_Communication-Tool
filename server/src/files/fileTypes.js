const path = require('path');

// FR-FIL-02 and section 4.6: only these types, checked two ways.
// 1. The extension has to be on the list.
// 2. The first bytes of the file (its "signature" or "magic number") have
//    to match that type. Renaming virus.exe to notes.pdf passes check 1
//    but fails check 2, because an .exe starts with "MZ", not "%PDF".
//
// DOCX, XLSX, and PPTX are ZIP archives inside, so they all start with the
// ZIP signature "PK". To tell them apart we look for the folder name each
// one uses (word/, xl/, ppt/), which ZIP stores as plain text in the file.

const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const TYPES = {
  '.pdf': { mime: 'application/pdf', magic: Buffer.from('%PDF-') },
  '.png': { mime: 'image/png', magic: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  '.jpg': { mime: 'image/jpeg', magic: Buffer.from([0xff, 0xd8, 0xff]) },
  '.jpeg': { mime: 'image/jpeg', magic: Buffer.from([0xff, 0xd8, 0xff]) },
  '.docx': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    magic: ZIP,
    folder: 'word/',
  },
  '.xlsx': {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    magic: ZIP,
    folder: 'xl/',
  },
  '.pptx': {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    magic: ZIP,
    folder: 'ppt/',
  },
};

const ALLOWED_TEXT = 'PDF, DOCX, XLSX, PPTX, PNG, or JPG';

// Returns { mime } if the file is allowed, or { error } saying why not.
function checkFile(filename, buffer) {
  const ext = path.extname(filename).toLowerCase();
  const type = TYPES[ext];
  if (!type) return { error: `That type of file isn't allowed. Upload a ${ALLOWED_TEXT} file.` };

  const startsRight = buffer.subarray(0, type.magic.length).equals(type.magic);
  const hasFolder = !type.folder || buffer.includes(Buffer.from(type.folder));
  if (!startsRight || !hasFolder) {
    return { error: `This file's contents don't match its ${ext} extension, so it wasn't uploaded.` };
  }
  return { mime: type.mime };
}

// Keeps the name people see, minus anything that could cause trouble:
// folder parts ("../../x"), control characters, and very long names.
// The name is only shown and used for downloads. On disk the file gets a
// random key, so a name can never point somewhere else on the server.
function cleanFilename(name) {
  // Control characters are codes 0-31 and 127 (things like newline and tab).
  const base = [...path.basename(String(name || ''))]
    .filter((ch) => ch.charCodeAt(0) > 31 && ch.charCodeAt(0) !== 127)
    .join('')
    .trim();
  if (!base) return 'file';
  if (base.length <= 200) return base;
  const ext = path.extname(base).slice(0, 10);
  return base.slice(0, 200 - ext.length) + ext;
}

module.exports = { checkFile, cleanFilename, ALLOWED_TEXT };
