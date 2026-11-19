import { useEffect, useState } from 'react';
import { api } from './api.js';
import LoginPage from './pages/LoginPage.jsx';
import SignupPage from './pages/SignupPage.jsx';
import HomePage from './pages/HomePage.jsx';
import NewPasswordPage from './pages/NewPasswordPage.jsx';

export default function App() {
  // undefined = still checking, null = logged out
  const [user, setUser] = useState(undefined);
  const [screen, setScreen] = useState('login');

  useEffect(() => {
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => setUser(null));
  }, []);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
    setScreen('login');
  }

  if (user === undefined) return <p className="loading">Loading...</p>;

  if (!user) {
    return screen === 'signup' ? (
      <SignupPage onSignup={setUser} onShowLogin={() => setScreen('login')} />
    ) : (
      <LoginPage onLogin={setUser} onShowSignup={() => setScreen('signup')} />
    );
  }

  if (user.must_change_password) {
    return <NewPasswordPage user={user} onDone={setUser} onLogout={logout} />;
  }

  return <HomePage user={user} onUserChange={setUser} onLogout={logout} />;
}
