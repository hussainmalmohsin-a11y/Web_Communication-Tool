// Shared file helpers. The server does the real checks (type by extension
// and contents, 10 MB limit). These only catch obvious mistakes before a
// big upload starts, so people don't wait just to be told no.

export const ACCEPT = '.pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg';
const EXTENSIONS = ACCEPT.split(',');
export const MAX_BYTES = 10 * 1024 * 1024;

export function quickCheck(file) {
  const name = file.name.toLowerCase();
  if (!EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return "That type of file isn't allowed. Upload a PDF, DOCX, XLSX, PPTX, PNG, or JPG file.";
  }
  if (file.size > MAX_BYTES) return 'Files can be up to 10 MB. This one is bigger.';
  if (file.size === 0) return 'That file is empty.';
  return null;
}

// 1536 -> "1.5 KB"
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(iso) {
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}
