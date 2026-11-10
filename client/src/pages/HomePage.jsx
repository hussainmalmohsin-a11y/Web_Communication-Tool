// Placeholder until the dashboard (workspaces, tasks, messages) is built.
export default function HomePage({ user, onLogout }) {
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
        <h2>Welcome, {user.full_name.split(' ')[0]}</h2>
        <p className="muted">
          Signed in as {user.email}
          {user.system_role === 'admin' ? ' (admin)' : ''}.
        </p>
        <p>Workspaces, messages, and tasks will show up here.</p>
      </main>
    </div>
  );
}
