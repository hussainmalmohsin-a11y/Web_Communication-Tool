import { useState } from 'react';
import { api } from '../api.js';
import Footer from '../components/Footer.jsx';

const MIN_PASSWORD = 10;

const EMPTY = { fullName: '', email: '', department: '', password: '', confirm: '' };

export default function SignupPage({ onSignup, onShowLogin }) {
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function update(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    // Clear a field's error as soon as the user starts fixing it.
    if (fieldErrors[name]) setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  }

  // Quick checks so people don't wait on the server for obvious mistakes.
  // The server checks everything again either way.
  function checkLocally() {
    const errs = {};
    if (!form.fullName.trim()) errs.fullName = 'Full name is required.';
    if (!form.email.trim()) errs.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errs.email = 'Enter a valid email address.';
    }
    if (form.password.length < MIN_PASSWORD) {
      errs.password = `Password must be at least ${MIN_PASSWORD} characters.`;
    }
    if (form.confirm !== form.password) errs.confirm = 'Passwords do not match.';
    return errs;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const errs = checkLocally();
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }

    setBusy(true);
    try {
      const body = {
        fullName: form.fullName,
        email: form.email,
        department: form.department,
        password: form.password,
      };
      const data = await api('/auth/signup', { method: 'POST', body });
      onSignup(data.user);
    } catch (err) {
      setFieldErrors(err.fields || {});
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function field(name, label, props = {}) {
    const msg = fieldErrors[name];
    return (
      <>
        <label htmlFor={name}>{label}</label>
        <input
          id={name}
          name={name}
          value={form[name]}
          onChange={update}
          aria-invalid={Boolean(msg)}
          aria-describedby={msg ? `${name}-error` : undefined}
          className={msg ? 'invalid' : undefined}
          {...props}
        />
        {msg && (
          <p id={`${name}-error`} className="field-error">
            {msg}
          </p>
        )}
      </>
    );
  }

  return (
    <main className="login">
      <form className="card" onSubmit={handleSubmit} noValidate>
        <h1>Create an account</h1>
        <p className="muted">It takes less than a minute.</p>

        {field('fullName', 'Full name', { autoComplete: 'name', required: true })}
        {field('email', 'Email', { type: 'email', autoComplete: 'email', required: true })}
        {field('department', 'Department (optional)', { autoComplete: 'organization-title' })}
        {field('password', 'Password', { type: 'password', autoComplete: 'new-password', required: true })}
        {!fieldErrors.password && <p className="hint">At least {MIN_PASSWORD} characters.</p>}
        {field('confirm', 'Confirm password', { type: 'password', autoComplete: 'new-password', required: true })}

        {error && !Object.keys(fieldErrors).some((k) => fieldErrors[k]) && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" disabled={busy}>
          {busy ? 'Creating account...' : 'Create account'}
        </button>

        <p className="switch">
          Already have an account?{' '}
          <button type="button" className="link" onClick={onShowLogin}>
            Log in
          </button>
        </p>
      </form>
      <Footer />
    </main>
  );
}
