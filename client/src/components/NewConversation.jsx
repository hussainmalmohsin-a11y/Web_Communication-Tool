import { useState } from 'react';
import { api } from '../api.js';
import { useUserSearch } from '../hooks/useUserSearch.js';

const MAX_GROUP = 25; // FR-MSG-02, same number the server checks, including you

// Pick one person for a direct conversation (FR-MSG-01), or two or more
// for a group (FR-MSG-02). The type follows from how many you pick.
export default function NewConversation({ user, onCreated, onCancel }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { results, searching, error: searchError } = useUserSearch(query);
  const pickedIds = new Set(picked.map((p) => p.id));
  const options = results.filter((u) => u.id !== user.id && !pickedIds.has(u.id));
  const isGroup = picked.length >= 2;
  const full = picked.length + 1 >= MAX_GROUP;

  function pick(person) {
    setPicked((current) => [...current, person]);
    setQuery('');
  }

  function unpick(person) {
    setPicked((current) => current.filter((p) => p.id !== person.id));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = isGroup
        ? { type: 'group', userIds: picked.map((p) => p.id), title }
        : { type: 'direct', userId: picked[0].id };
      const data = await api('/conversations', { method: 'POST', body });
      onCreated(data.conversation);
    } catch (err) {
      // Show the field message if there is one, it says more than the summary.
      setError(Object.values(err.fields)[0] || err.message);
      setBusy(false);
    }
  }

  return (
    <form className="panel new-convo" onSubmit={handleSubmit}>
      <h3>New conversation</h3>

      {picked.length > 0 && (
        <ul className="chips" aria-label="People in this conversation">
          {picked.map((p) => (
            <li key={p.id} className="chip">
              {p.full_name}
              <button type="button" className="chip-remove" onClick={() => unpick(p)} aria-label={`Remove ${p.full_name}`}>
                x
              </button>
            </li>
          ))}
        </ul>
      )}

      <label htmlFor="convo-search">{picked.length === 0 ? 'Who do you want to message?' : 'Add more people'}</label>
      <input
        id="convo-search"
        type="search"
        placeholder="Search by name or email"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoComplete="off"
        disabled={full}
      />
      {full && <p className="hint">A group can have up to {MAX_GROUP} people, including you.</p>}

      {query.trim() && (
        <ul className="search-results" aria-live="polite">
          {searching && options.length === 0 && <li className="muted">Searching...</li>}
          {!searching && options.length === 0 && <li className="muted">No one found for that search.</li>}
          {options.map((person) => (
            <li key={person.id} className="person-row">
              <div>
                <strong>{person.full_name}</strong>
                <p className="muted">
                  {person.email}
                  {person.department ? ` · ${person.department}` : ''}
                </p>
              </div>
              <button type="button" className="secondary" onClick={() => pick(person)}>
                Add
              </button>
            </li>
          ))}
        </ul>
      )}

      {isGroup && (
        <>
          <label htmlFor="convo-title">Group name (optional)</label>
          <input
            id="convo-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={80}
            placeholder="e.g. Hiring panel"
          />
        </>
      )}

      {(error || searchError) && (
        <p className="error" role="alert">
          {error || searchError}
        </p>
      )}

      <div className="actions">
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" disabled={picked.length === 0 || busy}>
          {busy ? 'Starting...' : isGroup ? 'Start group' : 'Start conversation'}
        </button>
      </div>
    </form>
  );
}
