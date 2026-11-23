import { useState } from 'react';
import { api } from '../api.js';
import { useUserSearch } from '../hooks/useUserSearch.js';

// Same order the server uses: owners first, then by name.
function sortMembers(list) {
  return [...list].sort((a, b) => {
    if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
    return a.full_name.localeCompare(b.full_name);
  });
}

export default function MembersPanel({ workspace, members, setMembers, user, onRemoved, onMyRoleChanged }) {
  // The server makes the real decision. This only decides which buttons to show.
  const canManage =
    !workspace.archived && (workspace.role === 'owner' || user.system_role === 'admin');
  const ownerCount = members.filter((m) => m.role === 'owner').length;

  const [error, setError] = useState('');
  const [confirmingId, setConfirmingId] = useState(null); // member waiting on "are you sure?"
  const [busyId, setBusyId] = useState(null); // member being added or removed right now

  // search box for adding people
  const [query, setQuery] = useState('');
  const { results, searching, error: searchError } = useUserSearch(query, canManage);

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
      // The live member:added event may have added them already.
      setMembers((current) =>
        current.some((m) => m.id === data.member.id) ? current : sortMembers([...current, data.member]),
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  // Hand over or share ownership (FR-WS-06 keeps at least one owner).
  async function changeRole(member, role) {
    setError('');
    setBusyId(member.id);
    try {
      const data = await api(`/workspaces/${workspace.id}/members/${member.id}`, {
        method: 'PATCH',
        body: { role },
      });
      setMembers((current) => sortMembers(current.map((m) => (m.id === member.id ? data.member : m))));
      if (member.id === user.id) onMyRoleChanged?.(role);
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

      {(error || searchError) && (
        <p className="error" role="alert">
          {error || searchError}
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

                {canManage && confirmingId !== m.id && m.role === 'member' && (
                  <button type="button" className="secondary" onClick={() => changeRole(m, 'owner')} disabled={busyId === m.id}>
                    Make owner
                  </button>
                )}
                {canManage && confirmingId !== m.id && m.role === 'owner' && !isLastOwner && (
                  <button type="button" className="secondary" onClick={() => changeRole(m, 'member')} disabled={busyId === m.id}>
                    {m.id === user.id ? 'Step down' : 'Make member'}
                  </button>
                )}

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
