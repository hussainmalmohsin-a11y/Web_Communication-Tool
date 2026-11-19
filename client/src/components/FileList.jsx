import { useState } from 'react';
import { api } from '../api.js';
import { formatBytes, formatDate } from '../files.js';

// FR-FIL-05: name, size, uploader, and date. Download is a plain link, the
// login cookie goes with it and the server checks membership (FR-FIL-03).
export default function FileList({ files, workspace, user, onDeleted, showTask = false, emptyText }) {
  const [confirmId, setConfirmId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  // FR-FIL-04: which Delete buttons to show. The server decides for real.
  const canDelete = (f) =>
    Boolean(workspace.role) && !workspace.archived && (f.uploader_id === user.id || workspace.role === 'owner');

  async function remove(file) {
    setError('');
    setBusyId(file.id);
    try {
      await api(`/files/${file.id}`, { method: 'DELETE' });
      onDeleted(file.id);
      setConfirmId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  if (files.length === 0) return <p className="muted">{emptyText}</p>;

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <ul className="member-list file-list">
        {files.map((f) => (
          <li key={f.id} className="person-row">
            <div className="file-info">
              <a href={`/api/files/${f.id}`} download={f.filename} className="file-name">
                {f.filename}
              </a>
              <p className="muted">
                {formatBytes(f.size_bytes)} · {f.uploader_name} · {formatDate(f.created_at)}
                {showTask && f.task_title ? ` · Task: ${f.task_title}` : ''}
                {f.message_id ? ' · Shared in chat' : ''}
              </p>
            </div>

            {canDelete(f) && (
              <div className="person-actions">
                {confirmId === f.id ? (
                  <span className="confirm">
                    <span>Delete this file?</span>
                    <button type="button" className="secondary" onClick={() => setConfirmId(null)} disabled={busyId === f.id}>
                      Cancel
                    </button>
                    <button type="button" className="danger" onClick={() => remove(f)} disabled={busyId === f.id}>
                      Yes, delete
                    </button>
                  </span>
                ) : (
                  <button type="button" className="secondary" onClick={() => setConfirmId(f.id)}>
                    Delete
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
