import Footer from './Footer.jsx';
import Icon from './Icon.jsx';

const FEATURES = [
  { icon: 'messages', title: 'Real-time chat', text: 'Direct, group, and workspace conversations.' },
  { icon: 'folder', title: 'Shared files', text: 'Upload once, find it later. No more attachments.' },
  { icon: 'tasks', title: 'Task boards', text: "See who owns what and what's due this week." },
];

function Brand() {
  return (
    <div className="brand">
      <span className="logo" aria-hidden="true">
        FP
      </span>
      <strong>Faculty Platform</strong>
    </div>
  );
}

// Login and sign up share this layout: a panel about the app on the left
// and the form on the right. On phones only the form is shown.
export default function AuthLayout({ children }) {
  return (
    <main className="auth">
      <section className="auth-hero" aria-label="About Faculty Platform">
        <Brand />
        <h2>Messages, files, and tasks for your whole department, all in one place.</h2>
        <p>
          Stop chasing email threads and shared drives. Every committee, course team, and project gets its own
          space.
        </p>
        <ul className="features">
          {FEATURES.map((f) => (
            <li key={f.title}>
              <span className="feature-icon">
                <Icon name={f.icon} />
              </span>
              <div>
                <strong>{f.title}</strong>
                <span>{f.text}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="auth-main">
        <Brand />
        {children}
        <Footer />
      </div>
    </main>
  );
}
