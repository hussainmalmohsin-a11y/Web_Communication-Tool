import { useState } from 'react';
import { api } from '../api.js';

// UC-07 / FR-USR-04. The browser reads the file as text and sends it, so
// the server never handles an uploaded file.
const MAX_BYTES = 100 * 1024; // the server's JSON size limit

// Builds a CSV of the new accounts and their temporary passwords so the
// admin can hand them out. Quotes every value so commas in names are safe.
function downloadPasswords(created) {
  const quote = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['name', 'email', 'temporary password'], ...created.map((c) => [c.user.full_name, c.user.email, c.temporaryPassword])];
  const blob = new Blob([lines.map((row) => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'new-accounts.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export default function ImportUsers({ onImported }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setResult(null);
    if (!file) {
      setError('Choose a CSV file first.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('That file is too big. Split it into files under 100 KB.');
      return;
    }

    setBusy(true);
    try {
      const csv = await file.text();
      const data = await api('/users/import', { method: 'POST', body: { csv } });
      setResult(data);
      if (data.created.length) onImported(data.created.map((c) => c.user));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h3>Import from CSV</h3>
      <p className="muted small">
        The first row must name the columns: <code>name</code>, <code>email</code>, and optionally{' '}
        <code>department</code>. Everyone imported starts as a standard user with a temporary password.
      </p>

      <form onSubmit={handleSubmit} className="import-form">
        <label htmlFor="import-file" className="visually-hidden">
          CSV file
        </label>
        <input
          id="import-file"
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            setFile(e.target.files[0] || null);
            setResult(null);
            setError('');
          }}
        />
        <button type="submit" disabled={busy || !file}>
          {busy ? 'Importing...' : 'Import'}
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {result && (
        <div className="import-report" role="status">
          <p>
            <strong>{result.created.length}</strong> {result.created.length === 1 ? 'account' : 'accounts'} created,{' '}
            <strong>{result.failed.length}</strong> {result.failed.length === 1 ? 'row' : 'rows'} skipped.
          </p>

          {result.created.length > 0 && (
            <div className="banner">
              <p>Their temporary passwords are only shown now. Download them before you leave this page.</p>
              <button type="button" onClick={() => downloadPasswords(result.created)}>
                Download new accounts and passwords
              </button>
            </div>
          )}

          {result.failed.length > 0 && (
            <table className="report-table">
              <caption className="visually-hidden">Rows that were not imported</caption>
              <thead>
                <tr>
                  <th scope="col">Line</th>
                  <th scope="col">Email</th>
                  <th scope="col">Problem</th>
                </tr>
              </thead>
              <tbody>
                {result.failed.map((f) => (
                  <tr key={f.line}>
                    <td>{f.line}</td>
                    <td>{f.email || <span className="muted">(none)</span>}</td>
                    <td>{f.errors.join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
