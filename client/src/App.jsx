import { useEffect, useState } from 'react';
import { api } from './api.js';
import LoginPage from './pages/LoginPage.jsx';
import HomePage from './pages/HomePage.jsx';

export default function App() {
  // undefined = still checking, null = logged out
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => setUser(null));
  }, []);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  }

  if (user === undefined) return <p className="loading">Loading...</p>;
  if (!user) return <LoginPage onLogin={setUser} />;
  return <HomePage user={user} onLogout={logout} />;
}
