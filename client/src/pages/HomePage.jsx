import { useState } from 'react';
import Workspaces from '../components/Workspaces.jsx';
import WorkspacePage from './WorkspacePage.jsx';
import MessagesPage from './MessagesPage.jsx';
import MyTasks from '../components/MyTasks.jsx';
import { SocketContext, useSocketConnection } from '../socket.js';
import { useConversations } from '../hooks/useConversations.js';

// The logged-in part of the app. It opens the live connection and shares
// it with everything inside, then closes it when you log out.
export default function HomePage({ user, onLogout }) {
  const socket = useSocketConnection();
  return (
    <SocketContext value={socket}>
      <Home user={user} onLogout={onLogout} />
    </SocketContext>
  );
}

// Split out from HomePage because hooks that read the socket (like
// useConversations) only see it from inside the provider above.
function Home({ user, onLogout }) {
  const convos = useConversations(user);
  const [view, setView] = useState('workspaces'); // 'workspaces' or 'messages'
  // The workspace being viewed and which tab to start on, or null for the list.
  const [openWorkspace, setOpenWorkspace] = useState(null);

  function showWorkspaces() {
    setView('workspaces');
    setOpenWorkspace(null);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <strong>Faculty Platform</strong>

        <nav className="main-nav" aria-label="Main">
          <button
            type="button"
            className="nav-item"
            aria-current={view === 'workspaces' ? 'page' : undefined}
            onClick={showWorkspaces}
          >
            Workspaces
          </button>
          <button
            type="button"
            className="nav-item"
            aria-current={view === 'messages' ? 'page' : undefined}
            onClick={() => setView('messages')}
          >
            Messages
            {convos.unreadTotal > 0 && (
              <span className="badge">
                {convos.unreadTotal}
                <span className="visually-hidden"> unread</span>
              </span>
            )}
          </button>
        </nav>

        <div className="topbar-right">
          <span className="muted user-name">{user.full_name}</span>
          <button className="secondary" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>

      <main className={view === 'messages' ? 'content wide' : 'content'}>
        {view === 'messages' && <MessagesPage user={user} convos={convos} />}

        {view === 'workspaces' && openWorkspace && (
          <WorkspacePage
            key={openWorkspace.id}
            workspaceId={openWorkspace.id}
            initialTab={openWorkspace.tab}
            user={user}
            convos={convos}
            onBack={() => setOpenWorkspace(null)}
          />
        )}

        {view === 'workspaces' && !openWorkspace && (
          <>
            <h2>Welcome, {user.full_name.split(' ')[0]}</h2>
            <p className="muted">
              Signed in as {user.email}
              {user.system_role === 'admin' ? ' (admin)' : ''}.
            </p>
            <MyTasks onOpenWorkspace={(id) => setOpenWorkspace({ id, tab: 'board' })} />
            <Workspaces onOpen={(id) => setOpenWorkspace({ id, tab: 'chat' })} />
          </>
        )}
      </main>
    </div>
  );
}
