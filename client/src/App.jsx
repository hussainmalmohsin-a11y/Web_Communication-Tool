import { useEffect, useState } from 'react';
import { api } from './api.js';
import LoginPage from './pages/LoginPage.jsx';
import SignupPage from './pages/SignupPage.jsx';
import HomePage from './pages/HomePage.jsx';
import NewPasswordPage from './pages/NewPasswordPage.jsx';
import PrivacyPage from './pages/PrivacyPage.jsx';
import TermsPage from './pages/TermsPage.jsx';

// The legal pages have their own addresses so they can be linked to from
// anywhere, logged in or not (FR-LEG-01). Everything else is one screen
// that switches by state, so a full router isn't worth adding for two pages.
const LEGAL_PAGES = { '/privacy': PrivacyPage, '/terms': TermsPage };

export default function App() {
  const LegalPage = LEGAL_PAGES[window.location.pathname];
  if (LegalPage) return <LegalPage />;
  return <MainApp />;
}

function MainApp() {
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
