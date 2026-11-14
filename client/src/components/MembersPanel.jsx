import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Same order the server uses: owners first, then by name.
function sortMembers(list) {
  return [...list].sort((a, b) => {
    if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
    return a.full_name.localeCompare(b.full_name);
  });
}

export default function MembersPanel({ workspace, members, setMembers, user, onRemoved }) {
  // The server makes the real decision. This only decides which buttons to show.
  const canManage =
    !workspace.archived && (workspace.role === 'owner' || user.system_role === 'admin');
  const ownerCount = members.filter((m) => m.role === 'owner').length;

  const [error, setError] = useState('');
  const [confirmingId, setConfirmingId] = useState(null); // member waiting on "are you sure?"
  const [busyId, setBusyId] = useState(null); // member being added or removed right now

  // search box for adding people
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  // Wait until the user stops typing for 300 ms before searching, so we
  // don't send a request on every key press.
  useEffect(() => {
    const text = query.trim();
    if (!canManage || !text) {
      setResults([]);
      return undefined;
    }

    let stale = false; // set when a newer search starts, so old answers are ignored
    setSearching(true);
    const timer = setTimeout(() => {
      api(`/users?q=${encodeURIComponent(text)}`)
        .then((data) => {
          if (!stale) setResults(data.users);
        })
        .catch((err) => {
          if (!stale) setError(err.message);
        })
        .finally(() => {
          if (!stale) setSearching(false);
        });
    }, 300);

    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, canManage]);

  const memberIds = new Set(members.map((m) => m.id));
  const addable = results.filter((u) => !memberIds.has(u.id));

  async function addMember(person) {
    setError('');
    setBusyId(person.id);
    try {
      const data = await api(`/workspaces/${workspace.id}/members`, {
        method: 'POST',
        body: { userId: person.id },
      });
      setMembers((current) => sortMembers([...current, data.member]));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function removeMember(member) {
    setError('');
    setBusyId(member.id);
    try {
      await api(`/workspaces/${workspace.id}/members/${member.id}`, { method: 'DELETE' });
      setMembers((current) => current.filter((m) => m.id !== member.id));
      setConfirmingId(null);
      onRemoved(member.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="members">
      <div className="section-head">
        <h3>
          {members.length} {members.length === 1 ? 'member' : 'members'}
        </h3>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {canManage && (
        <div className="panel">
          <label htmlFor="member-search">Add a member</label>
          <input
            id="member-search"
            type="search"
            placeholder="Search by name or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />

          {query.trim() && (
            <ul className="search-results" aria-live="polite">
              {searching && addable.length === 0 && <li className="muted">Searching...</li>}
              {!searching && addable.length === 0 && (
                <li className="muted">No one to add for that search.</li>
              )}
              {addable.map((person) => (
                <li key={person.id} className="person-row">
                  <div>
                    <strong>{person.full_name}</strong>
                    <p className="muted">
                      {person.email}
                      {person.department ? ` · ${person.department}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addMember(person)}
                    disabled={busyId === person.id}
                  >
                    {busyId === person.id ? 'Adding...' : 'Add'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {workspace.archived && (
        <p className="muted">This workspace is archived, so its members cannot be changed.</p>
      )}

      <ul className="member-list">
        {members.map((m) => {
          // FR-WS-06: hide Remove on the only owner. The server blocks it too.
          const isLastOwner = m.role === 'owner' && ownerCount === 1;

          return (
            <li key={m.id} className="person-row">
              <div>
                <strong>{m.full_name}</strong>
                {m.id === user.id && <span className="muted"> (you)</span>}
                <p className="muted">
                  {m.email}
                  {m.department ? ` · ${m.department}` : ''}
                </p>
              </div>

              <div className="person-actions">
                <span className="tag">{m.role}</span>

                {canManage && !isLastOwner && confirmingId !== m.id && (
                  <button type="button" className="secondary" onClick={() => setConfirmingId(m.id)}>
                    Remove
                  </button>
                )}

                {confirmingId === m.id && (
                  <span className="confirm">
                    <span>Remove {m.full_name.split(' ')[0]}?</span>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setConfirmingId(null)}
                      disabled={busyId === m.id}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => removeMember(m)}
                      disabled={busyId === m.id}
                    >
                      {busyId === m.id ? 'Removing...' : 'Yes, remove'}
                    </button>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
