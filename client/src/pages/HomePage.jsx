import { useState } from 'react';
import Workspaces from '../components/Workspaces.jsx';
import WorkspacePage from './WorkspacePage.jsx';
import MessagesPage from './MessagesPage.jsx';
import MyTasks from '../components/MyTasks.jsx';
import AdminPage from './AdminPage.jsx';
import ProfilePage from './ProfilePage.jsx';
import Footer from '../components/Footer.jsx';
import DirectoryPage from './DirectoryPage.jsx';
import RecentConversations from '../components/RecentConversations.jsx';
import { SocketContext, useSocketConnection } from '../socket.js';
import { useConversations } from '../hooks/useConversations.js';

// The logged-in part of the app. It opens the live connection and shares
// it with everything inside, then closes it when you log out.
export default function HomePage({ user, onUserChange, onLogout }) {
  const socket = useSocketConnection();
  return (
    <SocketContext value={socket}>
      <Home user={user} onUserChange={onUserChange} onLogout={onLogout} />
    </SocketContext>
  );
}

// Split out from HomePage because hooks that read the socket (like
// useConversations) only see it from inside the provider above.
function Home({ user, onUserChange, onLogout }) {
  const convos = useConversations(user);
  const [view, setView] = useState('workspaces'); // 'workspaces', 'messages', 'directory', 'admin', or 'profile'
  const isAdmin = user.system_role === 'admin';
  // The workspace being viewed and which tab to start on, or null for the list.
  const [openWorkspace, setOpenWorkspace] = useState(null);
  // Which conversation the Messages screen should open with, when we send someone there.
  const [openConversationId, setOpenConversationId] = useState(null);

  function showWorkspaces() {
    setView('workspaces');
    setOpenWorkspace(null);
  }

  function openConversation(conversation) {
    if (conversation.id) convos.upsert(conversation);
    setOpenConversationId(conversation.id);
    setView('messages');
  }

  const navItem = (id, label, extra = null, onClick = () => setView(id)) => (
    <button type="button" className="nav-item" aria-current={view === id ? 'page' : undefined} onClick={onClick}>
      {label}
      {extra}
    </button>
  );

  return (
    <div className="shell">
      <header className="topbar">
        <strong>Faculty Platform</strong>

        <nav className="main-nav" aria-label="Main">
          {navItem('workspaces', 'Home', null, showWorkspaces)}
          {navItem(
            'messages',
            'Messages',
            convos.unreadTotal > 0 && (
              <span className="badge">
                {convos.unreadTotal}
                <span className="visually-hidden"> unread</span>
              </span>
            ),
            () => {
              setOpenConversationId(null);
              setView('messages');
            },
          )}
          {navItem('directory', 'Directory')}
          {isAdmin && navItem('admin', 'Admin')}
          {navItem('profile', 'Profile')}
        </nav>

        <div className="topbar-right">
          <span className="muted user-name">{user.full_name}</span>
          <button className="secondary" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>

      <main className={view === 'messages' ? 'content wide' : 'content'}>
        {view === 'messages' && (
          <MessagesPage key={openConversationId || 'list'} user={user} convos={convos} initialOpenId={openConversationId} />
        )}
        {view === 'directory' && <DirectoryPage user={user} onMessage={openConversation} />}
        {view === 'admin' && isAdmin && <AdminPage user={user} onUserChange={onUserChange} />}
        {view === 'profile' && <ProfilePage user={user} onUserChange={onUserChange} />}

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
            <RecentConversations user={user} convos={convos} onOpen={openConversation} />
            <MyTasks onOpenWorkspace={(id) => setOpenWorkspace({ id, tab: 'board' })} />
            <Workspaces onOpen={(id) => setOpenWorkspace({ id, tab: 'chat' })} />
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
