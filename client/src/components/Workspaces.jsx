import { useEffect, useState } from 'react';
import { api } from '../api.js';

const EMPTY = { name: '', type: 'committee', description: '' };

export default function Workspaces({ onOpen }) {
  const [list, setList] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/workspaces')
      .then((data) => setList(data.workspaces))
      .catch((err) => setLoadError(err.message));
  }, []);

  function update(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    if (fieldErrors[name]) setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  }

  function cancel() {
    setShowForm(false);
    setForm(EMPTY);
    setFieldErrors({});
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFieldErrors({ name: 'Name is required.' });
      return;
    }

    setBusy(true);
    try {
      const data = await api('/workspaces', { method: 'POST', body: form });
      // Add it to the list without reloading everything.
      setList((current) =>
        [...current, data.workspace].sort((a, b) => a.name.localeCompare(b.name)),
      );
      cancel();
    } catch (err) {
      setFieldErrors(Object.keys(err.fields).length ? err.fields : { name: err.message });
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <p className="error">Could not load workspaces: {loadError}</p>;
  if (list === null) return <p className="muted">Loading workspaces...</p>;

  return (
    <section>
      <div className="section-head">
        <h3>Your workspaces</h3>
        {!showForm && <button onClick={() => setShowForm(true)}>New workspace</button>}
      </div>

      {showForm && (
        <form className="panel" onSubmit={handleCreate} noValidate>
          <label htmlFor="ws-name">Name</label>
          <input
            id="ws-name"
            name="name"
            value={form.name}
            onChange={update}
            maxLength={80}
            aria-invalid={Boolean(fieldErrors.name)}
            className={fieldErrors.name ? 'invalid' : undefined}
            autoFocus
          />
          {fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}

          <label htmlFor="ws-type">Type</label>
          <select id="ws-type" name="type" value={form.type} onChange={update}>
            <option value="committee">Committee</option>
            <option value="department">Department</option>
          </select>

          <label htmlFor="ws-description">Description (optional)</label>
          <textarea
            id="ws-description"
            name="description"
            value={form.description}
            onChange={update}
            maxLength={500}
            rows={3}
          />
          {fieldErrors.description && <p className="field-error">{fieldErrors.description}</p>}

          <div className="actions">
            <button type="button" className="secondary" onClick={cancel}>
              Cancel
            </button>
            <button type="submit" disabled={busy}>
              {busy ? 'Creating...' : 'Create'}
            </button>
          </div>
        </form>
      )}

      {list.length === 0 && !showForm ? (
        <p className="muted">You are not in any workspaces yet. Create one to get started.</p>
      ) : (
        <ul className="ws-list">
          {list.map((w) => (
            <li key={w.id}>
              {/* A real button, so it works with the keyboard and screen readers. */}
              <button type="button" className="ws-item" onClick={() => onOpen(w.id)}>
                <div className="ws-card-top">
                  <span className={`ws-mono tone-${w.name.charCodeAt(0) % 4}`} aria-hidden="true">
                    {w.name.trim()[0]?.toUpperCase()}
                  </span>
                  <div className="ws-meta">
                    <span className="tag">{w.type}</span>
                    {w.role === 'owner' && <span className="tag">owner</span>}
                    {w.archived && <span className="tag">archived</span>}
                  </div>
                </div>
                <div>
                  <strong>{w.name}</strong>
                  {w.description && <p className="muted">{w.description}</p>}
                </div>
                <span className="muted ws-footer">
                  {w.member_count} {w.member_count === 1 ? 'member' : 'members'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
