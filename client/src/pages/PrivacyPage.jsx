import LegalLayout from '../components/LegalLayout.jsx';

// FR-LEG-01. Written to match what the platform actually stores and who can
// see it, so it stays true as long as the code does. Placeholder until approved.
export default function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy" updated="November 2026">
      <p>
        Faculty Platform is a place for faculty to message each other, share files, and track tasks in workspaces.
        This page explains what information the platform keeps, why, and who can see it.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li>
          <strong>Your account:</strong> your name, email address, department, and whether you are an administrator
          or a standard user.
        </li>
        <li>
          <strong>What you add:</strong> the messages you send, the tasks you create or are assigned, and the files
          you upload, along with when you added them.
        </li>
        <li>
          <strong>Sign in details:</strong> your password, stored only as a one-way hash that cannot be turned back
          into the password, and a count of recent failed sign in attempts used to lock an account after five wrong
          tries.
        </li>
        <li>
          <strong>Read status:</strong> when you last opened each conversation, so we can show unread counts.
        </li>
      </ul>

      <h2>Why we keep it</h2>
      <p>
        Only to run the platform: to let you sign in, show you your workspaces and conversations, deliver messages,
        and keep your work in one place. We do not sell your information, show ads, or share it with anyone for
        marketing.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>Messages in a direct or group conversation are visible only to the people in that conversation.</li>
        <li>A workspace's chat, tasks, and files are visible only to that workspace's members.</li>
        <li>
          Your name, email, and department appear in the directory so colleagues can find you and add you to
          workspaces.
        </li>
        <li>
          Administrators manage accounts (they can create, edit, and deactivate them and reset passwords). Being an
          administrator does not let someone read private conversations or open the files of a workspace they are
          not a member of.
        </li>
      </ul>

      <h2>Cookies</h2>
      <p>
        We use a single cookie to keep you signed in. It cannot be read by scripts on the page, it is only sent over
        a secure connection, and it ends when you sign out or after 8 hours without activity. We do not use
        tracking or advertising cookies.
      </p>

      <h2>Where it is stored</h2>
      <p>
        Your information and files are stored on servers run by our hosting provider, Render. All traffic between
        your browser and the platform is encrypted.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Accounts are deactivated rather than deleted, so that past messages and tasks still make sense to the people
        who worked with you. A deactivated account cannot sign in. When a file is deleted, the file itself is
        removed, not just hidden.
      </p>

      <h2>Your choices</h2>
      <p>
        You can update your name and department and change your password on your Profile page at any time. To have
        your account deactivated, or to ask about the information we hold about you, contact the platform
        administrator.
      </p>

      <h2>Changes to this policy</h2>
      <p>If this policy changes, we will update it here and change the date at the top of the page.</p>
    </LegalLayout>
  );
}
