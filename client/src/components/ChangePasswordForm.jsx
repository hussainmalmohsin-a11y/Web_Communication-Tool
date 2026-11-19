import { useState } from 'react';
import { api } from '../api.js';

// FR-AUTH-07. Used on the Profile screen and on the "pick a new password"
// screen after a temporary one (FR-AUTH-08).
export default function ChangePasswordForm({ onChanged, currentLabel = 'Current password', submitLabel = 'Change password' }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  function update(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    setDone(false);
    if (fieldErrors[name]) setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    // Checked here only to catch typos early. The server checks the rest.
    if (form.newPassword !== form.confirm) {
      setFieldErrors({ confirm: 'The two new passwords do not match.' });
      return;
    }

    setBusy(true);
    try {
      const data = await api('/auth/password', {
        method: 'POST',
        body: { currentPassword: form.currentPassword, newPassword: form.newPassword },
      });
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      setDone(true);
      onChanged?.(data.user);
    } catch (err) {
      setFieldErrors(err.fields || {});
      if (!Object.keys(err.fields || {}).length) setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const field = (name, label, autoComplete, hint) => (
    <>
      <label htmlFor={`pw-${name}`}>{label}</label>
      <input
        id={`pw-${name}`}
        name={name}
        type="password"
        value={form[name]}
        onChange={update}
        autoComplete={autoComplete}
        aria-invalid={Boolean(fieldErrors[name])}
        className={fieldErrors[name] ? 'invalid' : undefined}
      />
      {fieldErrors[name] && <p className="field-error">{fieldErrors[name]}</p>}
      {hint && !fieldErrors[name] && <p className="hint">{hint}</p>}
    </>
  );

  return (
    <form className="panel" onSubmit={handleSubmit} noValidate>
      {field('currentPassword', currentLabel, 'current-password')}
      {field('newPassword', 'New password', 'new-password', 'At least 10 characters.')}
      {field('confirm', 'Type the new password again', 'new-password')}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="muted" role="status">
          Password changed. You've been signed out on your other devices.
        </p>
      )}

      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
