import { useState } from 'react';

// Shows a temporary password once (FR-AUTH-08). Nobody can see it again
// after this, so the admin needs to copy it now and pass it on.
export default function TempPassword({ name, password, onDismiss }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      // Clipboard access can be blocked. The password is still on screen to copy by hand.
      setCopied(false);
    }
  }

  return (
    <div className="banner temp-password" role="status">
      <p>
        Temporary password for <strong>{name}</strong>. It won't be shown again, so pass it on now. They'll pick their
        own the first time they log in.
      </p>
      <p className="temp-row">
        <code>{password}</code>
        <button type="button" className="secondary" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        {onDismiss && (
          <button type="button" className="link" onClick={onDismiss}>
            Done
          </button>
        )}
      </p>
    </div>
  );
}
