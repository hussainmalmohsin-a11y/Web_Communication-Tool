import { useState } from 'react';
import Workspaces from '../components/Workspaces.jsx';
import WorkspacePage from './WorkspacePage.jsx';

export default function HomePage({ user, onLogout }) {
  // id of the workspace being viewed, or null for the dashboard
  const [openWorkspaceId, setOpenWorkspaceId] = useState(null);

  return (
    <div className="shell">
      <header className="topbar">
        <strong>Faculty Platform</strong>
        <div className="topbar-right">
          <span className="muted">{user.full_name}</span>
          <button className="secondary" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>

      <main className="content">
        {openWorkspaceId ? (
          <WorkspacePage
            workspaceId={openWorkspaceId}
            user={user}
            onBack={() => setOpenWorkspaceId(null)}
          />
        ) : (
          <>
            <h2>Welcome, {user.full_name.split(' ')[0]}</h2>
            <p className="muted">
              Signed in as {user.email}
              {user.system_role === 'admin' ? ' (admin)' : ''}.
            </p>
            <Workspaces onOpen={setOpenWorkspaceId} />
          </>
        )}
      </main>
    </div>
  );
}
