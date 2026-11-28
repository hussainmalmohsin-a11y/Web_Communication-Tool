import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useSocketEvent } from '../socket.js';
import MembersPanel from '../components/MembersPanel.jsx';
import ChatPanel from '../components/ChatPanel.jsx';
import TaskBoard from '../components/TaskBoard.jsx';
import FilesPanel from '../components/FilesPanel.jsx';
import WorkspaceSettings from '../components/WorkspaceSettings.jsx';

// Section 4.7 of the design doc: the workspace screen has four tabs.
const TABS = [
  { id: 'chat', label: 'Chat' },
  { id: 'board', label: 'Board' },
  { id: 'files', label: 'Files' },
  { id: 'members', label: 'Members' },
];

function sortMembers(list) {
  return [...list].sort((a, b) => {
    if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
    return a.full_name.localeCompare(b.full_name);
  });
}

export default function WorkspacePage({ workspaceId, initialTab = 'chat', user, convos, onBack }) {
  const [workspace, setWorkspace] = useState(null);
  const [members, setMembers] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState(initialTab);
  const [showSettings, setShowSettings] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api(`/workspaces/${workspaceId}`)
      .then((data) => {
        setWorkspace(data.workspace);
        setMembers(data.members);
      })
      .catch((err) => setLoadError(err.message));
  }, [workspaceId]);

  const isAdmin = user.system_role === 'admin';
  const canManage = workspace && (workspace.role === 'owner' || isAdmin);

  // Keeps what we already know (role, channel) when the server sends only
  // the workspace's own columns.
  function mergeWorkspace(updated) {
    setWorkspace((current) => ({ ...current, ...updated, role: current.role, channel_id: current.channel_id }));
  }

  // If you are removed you lose access, so go back to the list.
  // Admins keep access either way.
  function handleRemoved(userId) {
    if (userId === user.id && !isAdmin) onBack();
  }

  // Section 4.5: changes made by other people show up without a reload.
  const mine = (e) => e.workspaceId === workspaceId;
  useSocketEvent('workspace:updated', (e) => mine(e) && mergeWorkspace(e.workspace));
  useSocketEvent('member:added', (e) => {
    if (!mine(e)) return;
    setMembers((list) => (list.some((m) => m.id === e.member.id) ? list : sortMembers([...list, e.member])));
  });
  useSocketEvent('member:removed', (e) => {
    if (!mine(e)) return;
    setMembers((list) => list.filter((m) => m.id !== e.userId));
    if (e.userId === user.id && !isAdmin) {
      setNotice('You were removed from this workspace.');
      setTimeout(onBack, 1500);
    }
  });
  useSocketEvent('member:updated', (e) => {
    if (!mine(e)) return;
    setMembers((list) => sortMembers(list.map((m) => (m.id === e.member.id ? e.member : m))));
    // My own role changed, so the buttons I should see change too.
    if (e.member.id === user.id) setWorkspace((w) => ({ ...w, role: e.member.role }));
  });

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

      {notice && (
        <p className="banner" role="status">
          {notice}
        </p>
      )}

      <div className="ws-head">
        <span className={`ws-mono tone-${workspace.name.charCodeAt(0) % 4}`} aria-hidden="true">
          {workspace.name.trim()[0]?.toUpperCase()}
        </span>
        <h2>{workspace.name}</h2>
        <span className="tag">{workspace.type}</span>
        {workspace.archived && <span className="tag">archived</span>}
        {canManage && !showSettings && (
          <button type="button" className="secondary push-right" onClick={() => setShowSettings(true)}>
            Settings
          </button>
        )}
      </div>
      {workspace.description && <p className="muted">{workspace.description}</p>}

      {showSettings && (
        <WorkspaceSettings workspace={workspace} onSaved={mergeWorkspace} onClose={() => setShowSettings(false)} />
      )}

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
        {tab === 'chat' && <ChatPanel workspace={workspace} members={members} user={user} convos={convos} />}
        {tab === 'board' && <TaskBoard workspace={workspace} members={members} user={user} />}
        {tab === 'members' && (
          <MembersPanel
            workspace={workspace}
            members={members}
            setMembers={setMembers}
            user={user}
            onRemoved={handleRemoved}
            onMyRoleChanged={(role) => setWorkspace((w) => ({ ...w, role }))}
          />
        )}
        {tab === 'files' && <FilesPanel workspace={workspace} user={user} />}
      </div>
    </section>
  );
}
