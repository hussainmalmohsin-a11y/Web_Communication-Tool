import ChangePasswordForm from '../components/ChangePasswordForm.jsx';
import Footer from '../components/Footer.jsx';

// FR-AUTH-08: someone who logged in with a temporary password lands here
// and can't reach the rest of the app until they pick their own.
// (The server enforces the same rule, so this screen is only the friendly part.)
export default function NewPasswordPage({ user, onDone, onLogout }) {
  return (
    <main className="login">
      <div className="auth-card wide-card">
        <h1>Pick a new password</h1>
        <p className="muted">
          Welcome, {user.full_name.split(' ')[0]}. You signed in with a temporary password. Choose your own to continue.
        </p>
        <ChangePasswordForm onChanged={onDone} currentLabel="Temporary password" submitLabel="Save and continue" />
        <p className="switch">
          <button type="button" className="link" onClick={onLogout}>
            Log out
          </button>
        </p>
      </div>
      <Footer />
    </main>
  );
}
