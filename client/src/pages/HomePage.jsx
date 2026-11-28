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
import Icon from '../components/Icon.jsx';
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

  const navItem = (id, label, icon, extra = null, onClick = () => setView(id)) => (
    <button type="button" className="nav-item" aria-current={view === id ? 'page' : undefined} onClick={onClick}>
      <Icon name={icon} />
      {label}
      {extra}
    </button>
  );

  const firstName = user.full_name.split(' ')[0];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            FP
          </span>
          <strong>Faculty Platform</strong>
        </div>

        <nav className="main-nav" aria-label="Main">
          <p className="nav-label">Workspace</p>
          {navItem('workspaces', 'Home', 'home', null, showWorkspaces)}
          {navItem(
            'messages',
            'Messages',
            'messages',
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
          {navItem('directory', 'Directory', 'directory')}
          {isAdmin && navItem('admin', 'Admin', 'admin')}
          {navItem('profile', 'Profile', 'profile')}
        </nav>

        <div className="account">
          <span className="avatar" aria-hidden="true">
            {initials(user.full_name)}
          </span>
          <div className="account-text">
            <span className="user-name">{user.full_name}</span>
            <span className="account-email">{user.email}</span>
          </div>
          <button type="button" className="icon-button" onClick={onLogout} aria-label="Log out" title="Log out">
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>

      <div className="main-col">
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
              <h1 className="page-title">
                {greeting()}, {firstName}
              </h1>
              <p className="muted page-subtitle">
                Signed in as {user.email}
                {user.system_role === 'admin' ? ' (admin)' : ''}.
              </p>
              <div className="dashboard">
                <Workspaces onOpen={(id) => setOpenWorkspace({ id, tab: 'chat' })} />
                <div className="dashboard-side">
                  <MyTasks onOpenWorkspace={(id) => setOpenWorkspace({ id, tab: 'board' })} />
                  <RecentConversations user={user} convos={convos} onOpen={openConversation} />
                </div>
              </div>
            </>
          )}
        </main>

        <Footer />
      </div>
    </div>
  );
}

// "Jordan Rivera" -> "JR", shown in the round avatar in the sidebar.
function initials(name) {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}
