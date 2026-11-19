import { useRef, useState } from 'react';
import { api } from '../api.js';
import { ACCEPT, quickCheck } from '../files.js';

// Upload one file to a workspace, optionally attached to a task (FR-FIL-01).
export default function FileUpload({ workspaceId, taskId, onUploaded, label = 'Upload a file' }) {
  const inputRef = useRef(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputId = `upload-${workspaceId}-${taskId || 'ws'}`;

  async function handleChange(e) {
    const file = e.target.files[0];
    setError('');
    if (!file) return;

    const problem = quickCheck(file);
    if (problem) {
      setError(problem);
      e.target.value = '';
      return;
    }

    // FormData is how a browser sends a file: the same format as a plain
    // HTML form with enctype="multipart/form-data".
    const form = new FormData();
    form.append('file', file);
    if (taskId) form.append('taskId', String(taskId));

    setBusy(true);
    try {
      const data = await api(`/workspaces/${workspaceId}/files`, { method: 'POST', body: form });
      onUploaded(data.file);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      // Clear it so picking the same file again still fires onChange.
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="file-upload">
      {/* The label is styled as the button. Clicking it opens the file picker. */}
      <label htmlFor={inputId} className={busy ? 'upload-button busy' : 'upload-button'}>
        {busy ? 'Uploading...' : label}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPT}
        onChange={handleChange}
        disabled={busy}
        className="visually-hidden"
      />
      <span className="muted small">PDF, DOCX, XLSX, PPTX, PNG, or JPG, up to 10 MB.</span>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
