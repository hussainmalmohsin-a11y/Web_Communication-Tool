import Footer from './Footer.jsx';

// Shared frame for the Privacy Policy and Terms of Use (FR-LEG-01).
// Section 4.7: the text is a placeholder until the supervisor or the
// university confirms the wording, so every page says so up top.
export default function LegalLayout({ title, updated, children }) {
  return (
    <div className="legal-shell">
      <header className="topbar">
        <a href="/" className="brand-link">
          Faculty Platform
        </a>
      </header>

      <main className="content legal">
        <a href="/" className="back-link">
          Back to the platform
        </a>
        <h1>{title}</h1>
        <p className="muted">Last updated {updated}</p>
        <p className="banner" role="note">
          This is a draft. The final wording still needs to be reviewed and approved before the platform is used
          with real people and real data.
        </p>
        {children}
      </main>

      <Footer />
    </div>
  );
}
