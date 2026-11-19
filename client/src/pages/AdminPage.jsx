import { useEffect, useState } from 'react';
import { api } from '../api.js';
import TempPassword from '../components/TempPassword.jsx';
import ImportUsers from '../components/ImportUsers.jsx';

// Section 4.7 Admin: user list, create user form, CSV import with a result
// report (FR-USR-01, 02, 04, FR-AUTH-08). Only admins see the nav link,
// and the server refuses everyone else anyway (AC-02).

const EMPTY = { fullName: '', email: '', department: '', systemRole: 'standard' };

function sortUsers(list) {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return a.full_name.localeCompare(b.full_name);
  });
}

// The same fields for "Add user" and "Edit". Edit also has status.
function UserForm({ initial, isNew, onSaved, onCancel, me }) {
  const [form, setForm] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function update(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    if (fieldErrors[name]) setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = isNew
        ? await api('/users', { method: 'POST', body: form })
        : await api(`/users/${initial.id}`, { method: 'PATCH', body: form });
      onSaved(data);
    } catch (err) {
      setFieldErrors(err.fields || {});
      if (!Object.keys(err.fields || {}).length) setError(err.message);
      setBusy(false);
    }
  }

  const id = (name) => `${isNew ? 'new' : initial.id}-${name}`;
  const errorFor = (name) => fieldErrors[name] && <p className="field-error">{fieldErrors[name]}</p>;

  return (
    <form className="panel" onSubmit={handleSubmit} noValidate>
      <h3>{isNew ? 'Add a user' : `Edit ${initial.fullName}`}</h3>

      <label htmlFor={id('name')}>Full name</label>
      <input id={id('name')} name="fullName" value={form.fullName} onChange={update} maxLength={100} autoFocus />
      {errorFor('fullName')}

      <label htmlFor={id('email')}>Email</label>
      <input id={id('email')} name="email" type="email" value={form.email} onChange={update} maxLength={254} />
      {errorFor('email')}

      <label htmlFor={id('department')}>Department (optional)</label>
      <input id={id('department')} name="department" value={form.department} onChange={update} maxLength={100} />
      {errorFor('department')}

      <label htmlFor={id('role')}>Role</label>
      <select id={id('role')} name="systemRole" value={form.systemRole} onChange={update}>
        <option value="standard">Standard</option>
        <option value="admin">Admin</option>
      </select>
      {errorFor('systemRole')}

      {!isNew && initial.id === me.id && form.systemRole !== 'admin' && (
        <p className="hint">You'll lose access to this screen once you save.</p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="actions">
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" disabled={busy}>
          {busy ? 'Saving...' : isNew ? 'Add user' : 'Save'}
        </button>
      </div>
    </form>
  );
}

export default function AdminPage({ user: me, onUserChange }) {
  const [users, setUsers] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [confirm, setConfirm] = useState(null); // { id, action: 'deactivate' | 'reset' }
  const [busyId, setBusyId] = useState(null);
  const [rowError, setRowError] = useState('');
  const [temp, setTemp] = useState(null); // { name, password }

  useEffect(() => {
    api('/users?all=1')
      .then((data) => setUsers(data.users))
      .catch((err) => setLoadError(err.message));
  }, []);

  function replace(updated) {
    setUsers((list) => sortUsers(list.map((u) => (u.id === updated.id ? updated : u))));
    // Editing yourself (e.g. your name) should show up in the top bar too.
    if (updated.id === me.id) onUserChange(updated);
  }

  async function act(person, action) {
    setRowError('');
    setBusyId(person.id);
    try {
      if (action === 'reset') {
        const data = await api(`/users/${person.id}/reset-password`, { method: 'POST' });
        replace(data.user);
        setTemp({ name: person.full_name, password: data.temporaryPassword });
      } else {
        const status = action === 'deactivate' ? 'deactivated' : 'active';
        const data = await api(`/users/${person.id}`, { method: 'PATCH', body: { status } });
        // Deactivating yourself ends your own session, so start over at the login screen.
        if (person.id === me.id && status === 'deactivated') {
          window.location.reload();
          return;
        }
        replace(data.user);
      }
      setConfirm(null);
    } catch (err) {
      setRowError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  if (loadError) return <p className="error">Could not load users: {loadError}</p>;
  if (!users) return <p className="muted">Loading users...</p>;

  // Filtering a list of about 200 people is instant in the browser, so no
  // need to ask the server on every key press.
  const text = filter.trim().toLowerCase();
  const shown = text
    ? users.filter((u) => `${u.full_name} ${u.email} ${u.department || ''}`.toLowerCase().includes(text))
    : users;
  const activeCount = users.filter((u) => u.status === 'active').length;

  return (
    <section>
      <div className="section-head">
        <h2>Admin</h2>
        {!adding && <button onClick={() => setAdding(true)}>Add user</button>}
      </div>

      {temp && <TempPassword name={temp.name} password={temp.password} onDismiss={() => setTemp(null)} />}

      {adding && (
        <UserForm
          initial={EMPTY}
          isNew
          me={me}
          onCancel={() => setAdding(false)}
          onSaved={(data) => {
            setUsers((list) => sortUsers([...list, data.user]));
            setTemp({ name: data.user.full_name, password: data.temporaryPassword });
            setAdding(false);
          }}
        />
      )}

      <ImportUsers onImported={(created) => setUsers((list) => sortUsers([...list, ...created]))} />

      <div className="section-head">
        <h3>
          {activeCount} active of {users.length} users
        </h3>
      </div>

      <label htmlFor="user-filter" className="visually-hidden">
        Filter users
      </label>
      <input
        id="user-filter"
        type="search"
        placeholder="Filter by name, email, or department"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="full-width"
      />

      {rowError && (
        <p className="error" role="alert">
          {rowError}
        </p>
      )}

      <ul className="member-list">
        {shown.map((u) => (
          <li key={u.id} className="person-row user-row">
            {editingId === u.id ? (
              <UserForm
                initial={{
                  id: u.id,
                  fullName: u.full_name,
                  email: u.email,
                  department: u.department || '',
                  systemRole: u.system_role,
                }}
                me={me}
                onCancel={() => setEditingId(null)}
                onSaved={(data) => {
                  replace(data.user);
                  setEditingId(null);
                }}
              />
            ) : (
              <>
                <div>
                  <strong>{u.full_name}</strong>
                  {u.id === me.id && <span className="muted"> (you)</span>}
                  <p className="muted">
                    {u.email}
                    {u.department ? ` · ${u.department}` : ''}
                  </p>
                </div>

                <div className="person-actions">
                  {u.system_role === 'admin' && <span className="tag">admin</span>}
                  {u.status === 'deactivated' && <span className="tag">deactivated</span>}
                  {u.must_change_password && u.status === 'active' && <span className="tag">temporary password</span>}

                  {confirm?.id === u.id ? (
                    <span className="confirm">
                      <span>
                        {confirm.action === 'reset'
                          ? `Reset ${u.full_name.split(' ')[0]}'s password? They'll be signed out.`
                          : `Deactivate ${u.full_name.split(' ')[0]}? They'll be signed out right away.`}
                      </span>
                      <button type="button" className="secondary" onClick={() => setConfirm(null)} disabled={busyId === u.id}>
                        Cancel
                      </button>
                      <button type="button" className="danger" onClick={() => act(u, confirm.action)} disabled={busyId === u.id}>
                        {confirm.action === 'reset' ? 'Yes, reset' : 'Yes, deactivate'}
                      </button>
                    </span>
                  ) : (
                    <>
                      <button type="button" className="secondary" onClick={() => setEditingId(u.id)}>
                        Edit
                      </button>
                      {u.status === 'active' ? (
                        <>
                          <button type="button" className="secondary" onClick={() => setConfirm({ id: u.id, action: 'reset' })}>
                            Reset password
                          </button>
                          <button type="button" className="secondary" onClick={() => setConfirm({ id: u.id, action: 'deactivate' })}>
                            Deactivate
                          </button>
                        </>
                      ) : (
                        <button type="button" className="secondary" onClick={() => act(u, 'reactivate')} disabled={busyId === u.id}>
                          Reactivate
                        </button>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
        {shown.length === 0 && <li className="person-row muted">No one matches that filter.</li>}
      </ul>
    </section>
  );
}
