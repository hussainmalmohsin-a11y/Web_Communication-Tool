import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Section 4.7 Directory and FR-USR-05: search active colleagues and start
// a conversation with one (FR-MSG-01).
export default function DirectoryPage({ user, onMessage }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  // Same 300 ms wait as the other search boxes. An empty search lists the
  // first 20 people, so the page isn't blank when it opens.
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api(`/users?q=${encodeURIComponent(query.trim())}`)
        .then((data) => !stale && setPeople(data.users))
        .catch((err) => !stale && setError(err.message));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  async function startConversation(person) {
    setError('');
    setBusyId(person.id);
    try {
      // Reopens the existing conversation if there already is one.
      const data = await api('/conversations', { method: 'POST', body: { type: 'direct', userId: person.id } });
      onMessage(data.conversation);
    } catch (err) {
      setError(err.message);
      setBusyId(null);
    }
  }

  return (
    <section>
      <h2>Directory</h2>

      <label htmlFor="directory-search" className="visually-hidden">
        Search people
      </label>
      <input
        id="directory-search"
        type="search"
        placeholder="Search by name or email"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="full-width"
        autoComplete="off"
      />

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {people === null && !error && <p className="muted">Loading...</p>}
      {people?.length === 0 && <p className="muted">No one matches that search.</p>}

      {people?.length > 0 && (
        <ul className="member-list" aria-live="polite">
          {people.map((p) => (
            <li key={p.id} className="person-row">
              <div>
                <strong>{p.full_name}</strong>
                {p.id === user.id && <span className="muted"> (you)</span>}
                <p className="muted">
                  {p.email}
                  {p.department ? ` · ${p.department}` : ''}
                </p>
              </div>
              {p.id !== user.id && (
                <button type="button" onClick={() => startConversation(p)} disabled={busyId === p.id}>
                  {busyId === p.id ? 'Opening...' : 'Message'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {people?.length === 20 && <p className="muted small">Showing the first 20. Type more of a name to narrow it down.</p>}
    </section>
  );
}
