import { useState } from 'react';
import { api } from '../api.js';

// Rename, edit the description, archive, or unarchive (FR-WS-04).
// Only shown to owners and admins. The server checks again.
export default function WorkspaceSettings({ workspace, onSaved, onClose }) {
  const [form, setForm] = useState({ name: workspace.name, description: workspace.description || '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  function update(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    if (fieldErrors[name]) setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  }

  async function save(body) {
    setError('');
    setBusy(true);
    try {
      const data = await api(`/workspaces/${workspace.id}`, { method: 'PATCH', body });
      onSaved(data.workspace);
      return true;
    } catch (err) {
      setFieldErrors(err.fields || {});
      if (!Object.keys(err.fields || {}).length) setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (await save(form)) onClose();
  }

  return (
    <div className="panel">
      <h3>Workspace settings</h3>

      {workspace.archived ? (
        <p className="muted">This workspace is archived, so it is read-only. Unarchive it to make changes.</p>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="settings-form">
          <label htmlFor="ws-settings-name">Name</label>
          <input id="ws-settings-name" name="name" value={form.name} onChange={update} maxLength={80} />
          {fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}

          <label htmlFor="ws-settings-description">Description (optional)</label>
          <textarea
            id="ws-settings-description"
            name="description"
            value={form.description}
            onChange={update}
            maxLength={500}
            rows={3}
          />
          {fieldErrors.description && <p className="field-error">{fieldErrors.description}</p>}

          <div className="actions">
            <button type="button" className="secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" disabled={busy}>
              {busy ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="archive-row">
        {workspace.archived ? (
          <button type="button" className="secondary" disabled={busy} onClick={() => save({ archived: false })}>
            Unarchive workspace
          </button>
        ) : confirmArchive ? (
          <span className="confirm">
            <span>Archive it? Everyone keeps read access, but nothing can be changed.</span>
            <button type="button" className="secondary" onClick={() => setConfirmArchive(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={async () => {
                if (await save({ archived: true })) onClose();
              }}
            >
              Yes, archive
            </button>
          </span>
        ) : (
          <button type="button" className="secondary" onClick={() => setConfirmArchive(true)}>
            Archive workspace
          </button>
        )}
      </div>
    </div>
  );
}
