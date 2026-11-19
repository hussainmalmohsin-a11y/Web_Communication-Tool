import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PRIORITIES, STATUSES } from '../tasks.js';
import FilesPanel from './FilesPanel.jsx';

// Section 4.7 "Task detail": a side panel with every field, plus edit and
// delete. task is null when making a new one (UC-04).

function toForm(task) {
  return {
    title: task?.title || '',
    description: task?.description || '',
    assigneeId: task?.assignee_id ? String(task.assignee_id) : '',
    dueDate: task?.due_date || '',
    priority: task?.priority || 'medium',
    status: task?.status || 'todo',
  };
}

export default function TaskPanel({ task, workspace, members, user, rights, onSaved, onDeleted, onClose }) {
  const isNew = !task;
  const editable = isNew ? rights.canCreate : rights.canEdit;

  const [form, setForm] = useState(() => toForm(task));
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The version we're editing. Updated after a conflict so the next save works.
  const [version, setVersion] = useState(task?.updated_at);

  // Escape closes the panel, like most dialogs.
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function update(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    if (fieldErrors[name]) setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  }

  // Only send what changed, so we don't overwrite fields someone else
  // edited that this person never touched.
  function changedFields() {
    const before = toForm(task);
    const body = {};
    Object.keys(form).forEach((key) => {
      if (form[key] !== before[key]) body[key] = form[key];
    });
    if ('assigneeId' in body) body.assigneeId = body.assigneeId ? Number(body.assigneeId) : null;
    return body;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!form.title.trim()) {
      setFieldErrors({ title: 'Title is required.' });
      return;
    }

    setBusy(true);
    try {
      let data;
      if (isNew) {
        const { status: _status, ...body } = form; // new tasks always start in To Do
        data = await api(`/workspaces/${workspace.id}/tasks`, {
          method: 'POST',
          body: { ...body, assigneeId: body.assigneeId ? Number(body.assigneeId) : null },
        });
      } else {
        const body = changedFields();
        if (Object.keys(body).length === 0) {
          onClose();
          return;
        }
        data = await api(`/tasks/${task.id}`, { method: 'PATCH', body: { ...body, updatedAt: version } });
      }
      onSaved(data.task);
      onClose();
    } catch (err) {
      if (err.status === 409 && err.data.task) {
        // UC-05: someone saved first. Show their version so nothing is lost silently.
        onSaved(err.data.task);
        setForm(toForm(err.data.task));
        setVersion(err.data.task.updated_at);
        setNotice(`${err.message} Make your change again if you still need it.`);
      } else {
        setFieldErrors(err.fields || {});
        setError(Object.keys(err.fields || {}).length ? '' : err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setError('');
    try {
      await api(`/tasks/${task.id}`, { method: 'DELETE' });
      onDeleted(task.id);
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const fieldError = (name) =>
    fieldErrors[name] && <p className="field-error">{fieldErrors[name]}</p>;

  return (
    <div className="panel-backdrop" onClick={onClose}>
      {/* stopPropagation so clicks inside the panel don't reach the backdrop and close it */}
      <aside
        className="task-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-panel-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="task-panel-head">
          <h3 id="task-panel-title">{isNew ? 'New task' : editable ? 'Edit task' : 'Task'}</h3>
          <button type="button" className="secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {!isNew && (
          <p className="muted small">
            Added by {task.creator_name}
            {!editable && workspace.archived && '. This workspace is archived, so tasks are read-only.'}
            {!editable && !workspace.archived && '. Only its creator, its assignee, or an owner can change it.'}
          </p>
        )}

        {notice && (
          <p className="banner" role="status">
            {notice}
          </p>
        )}

        <form onSubmit={handleSubmit} noValidate className="task-form">
          {/* A fieldset with disabled turns off every field inside at once. */}
          <fieldset disabled={!editable || busy}>
            <label htmlFor="task-title">Title</label>
            <input
              id="task-title"
              name="title"
              value={form.title}
              onChange={update}
              maxLength={200}
              aria-invalid={Boolean(fieldErrors.title)}
              className={fieldErrors.title ? 'invalid' : undefined}
              autoFocus={editable}
            />
            {fieldError('title')}

            <label htmlFor="task-description">Description (optional)</label>
            <textarea
              id="task-description"
              name="description"
              value={form.description}
              onChange={update}
              maxLength={5000}
              rows={4}
            />
            {fieldError('description')}

            <label htmlFor="task-assignee">Assignee</label>
            <select id="task-assignee" name="assigneeId" value={form.assigneeId} onChange={update}>
              <option value="">Unassigned</option>
              {/* FR-TSK-03: only people in this workspace */}
              {members.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.full_name}
                </option>
              ))}
            </select>
            {fieldError('assigneeId')}

            <div className="field-pair">
              <div>
                <label htmlFor="task-due">Due date</label>
                <input id="task-due" name="dueDate" type="date" value={form.dueDate} onChange={update} />
                {fieldError('dueDate')}
              </div>
              <div>
                <label htmlFor="task-priority">Priority</label>
                <select id="task-priority" name="priority" value={form.priority} onChange={update}>
                  {PRIORITIES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!isNew && (
              <>
                <label htmlFor="task-status">Column</label>
                <select id="task-status" name="status" value={form.status} onChange={update}>
                  {STATUSES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </>
            )}
          </fieldset>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          {/* FR-FIL-01: files attached to this task. Any member can attach. */}
          {!isNew && (
            <section className="task-files" aria-label="Attachments">
              <h4>Attachments</h4>
              <FilesPanel workspace={workspace} user={user} taskId={task.id} compact />
            </section>
          )}

          {editable && (
            <div className="actions">
              {!isNew && rights.canDelete && !confirmDelete && (
                <button type="button" className="secondary push-left" onClick={() => setConfirmDelete(true)}>
                  Delete
                </button>
              )}
              {confirmDelete && (
                <span className="confirm push-left">
                  <span>Delete this task?</span>
                  <button type="button" className="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>
                    Cancel
                  </button>
                  <button type="button" className="danger" onClick={handleDelete} disabled={busy}>
                    Yes, delete
                  </button>
                </span>
              )}
              <button type="submit" disabled={busy}>
                {busy ? 'Saving...' : isNew ? 'Add task' : 'Save'}
              </button>
            </div>
          )}
        </form>
      </aside>
    </div>
  );
}
