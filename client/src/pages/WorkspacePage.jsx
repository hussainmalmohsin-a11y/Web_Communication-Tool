import { useEffect, useState } from 'react';
import { api } from '../api.js';
import MembersPanel from '../components/MembersPanel.jsx';

// Section 4.7 of the design doc: the workspace screen has four tabs.
// Members is built now. The other three fill in as those features land.
const TABS = [
  { id: 'chat', label: 'Chat' },
  { id: 'board', label: 'Board' },
  { id: 'files', label: 'Files' },
  { id: 'members', label: 'Members' },
];

const COMING_SOON = {
  chat: 'The workspace chat is not built yet.',
  board: 'The task board is not built yet.',
  files: 'File sharing is not built yet.',
};

export default function WorkspacePage({ workspaceId, user, onBack }) {
  const [workspace, setWorkspace] = useState(null);
  const [members, setMembers] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('members');

  useEffect(() => {
    api(`/workspaces/${workspaceId}`)
      .then((data) => {
        setWorkspace(data.workspace);
        setMembers(data.members);
      })
      .catch((err) => setLoadError(err.message));
  }, [workspaceId]);

  // If you remove yourself you lose access, so go back to the dashboard.
  // Admins keep access either way.
  function handleRemoved(userId) {
    if (userId === user.id && user.system_role !== 'admin') onBack();
  }

  const backButton = (
    <button type="button" className="link back" onClick={onBack}>
      Back to workspaces
    </button>
  );

  if (loadError) {
    return (
      <section>
        {backButton}
        <p className="error">Could not open this workspace: {loadError}</p>
      </section>
    );
  }
  if (!workspace) return <p className="muted">Loading workspace...</p>;

  return (
    <section>
      {backButton}

      <div className="ws-head">
        <h2>{workspace.name}</h2>
        <span className="tag">{workspace.type}</span>
        {workspace.archived && <span className="tag">archived</span>}
      </div>
      {workspace.description && <p className="muted">{workspace.description}</p>}

      <div className="tabs" role="tablist" aria-label="Workspace sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className="tab"
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'members' ? (
          <MembersPanel
            workspace={workspace}
            members={members}
            setMembers={setMembers}
            user={user}
            onRemoved={handleRemoved}
          />
        ) : (
          <p className="muted">{COMING_SOON[tab]}</p>
        )}
      </div>
    </section>
  );
}
