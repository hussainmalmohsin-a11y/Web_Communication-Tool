import { useState } from 'react';
import { api } from '../api.js';
import ChangePasswordForm from '../components/ChangePasswordForm.jsx';

// Section 4.7 Profile: name, department, change password
// (FR-USR-03, FR-AUTH-07). Email and role are set by an admin.
export default function ProfilePage({ user, onUserChange }) {
  const [form, setForm] = useState({ fullName: user.full_name, department: user.department || '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  function update(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    setSaved(false);
    if (fieldErrors[name]) setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await api(`/users/${user.id}`, { method: 'PATCH', body: form });
      onUserChange(data.user);
      setSaved(true);
    } catch (err) {
      setFieldErrors(err.fields || {});
      if (!Object.keys(err.fields || {}).length) setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow">
      <h2>Profile</h2>
      <p className="muted">
        {user.email}
        {user.system_role === 'admin' ? ' · admin' : ''}
      </p>

      <form className="panel" onSubmit={handleSubmit} noValidate>
        <label htmlFor="profile-name">Full name</label>
        <input
          id="profile-name"
          name="fullName"
          value={form.fullName}
          onChange={update}
          maxLength={100}
          autoComplete="name"
          aria-invalid={Boolean(fieldErrors.fullName)}
          className={fieldErrors.fullName ? 'invalid' : undefined}
        />
        {fieldErrors.fullName && <p className="field-error">{fieldErrors.fullName}</p>}

        <label htmlFor="profile-department">Department (optional)</label>
        <input id="profile-department" name="department" value={form.department} onChange={update} maxLength={100} />
        {fieldErrors.department && <p className="field-error">{fieldErrors.department}</p>}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="muted" role="status">
            Saved.
          </p>
        )}

        <div className="actions">
          <button type="submit" disabled={busy}>
            {busy ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>

      <h3>Change password</h3>
      <ChangePasswordForm onChanged={onUserChange} />
    </section>
  );
}
