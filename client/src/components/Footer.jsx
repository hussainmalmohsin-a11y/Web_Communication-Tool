// FR-LEG-01: the legal pages are linked from the login screen and the
// page footer. Plain links (not buttons) so they can be opened in a new
// tab, bookmarked, or shared.
export default function Footer() {
  return (
    <footer className="site-footer">
      <a href="/privacy">Privacy Policy</a>
      <span aria-hidden="true">·</span>
      <a href="/terms">Terms of Use</a>
    </footer>
  );
}
