import LegalLayout from '../components/LegalLayout.jsx';

// FR-LEG-01. Placeholder wording until approved (section 4.7).
export default function TermsPage() {
  return (
    <LegalLayout title="Terms of Use" updated="November 2026">
      <p>
        These terms apply to everyone who uses Faculty Platform. By signing in, you agree to them. If you do not
        agree, please do not use the platform.
      </p>

      <h2>Who can use it</h2>
      <p>
        The platform is for faculty and staff who have been given an account by an administrator, or who signed up
        with an allowed email address. Use it for your work, not for personal or commercial purposes.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>Keep your password to yourself. You are responsible for what happens under your account.</li>
        <li>
          If you were given a temporary password, you will be asked to choose your own the first time you sign in.
        </li>
        <li>If you think someone else has used your account, change your password and tell an administrator.</li>
      </ul>

      <h2>What you can and cannot do</h2>
      <p>Please treat the platform the way you would treat any shared workplace. Do not:</p>
      <ul>
        <li>harass, threaten, or insult other people;</li>
        <li>share anything illegal, or anything you do not have the right to share;</li>
        <li>share other people's private information without a good reason and their permission;</li>
        <li>upload files meant to cause harm, such as viruses;</li>
        <li>try to get into workspaces or conversations you are not part of, or test the platform's security;</li>
        <li>use automated tools to send messages or collect information from the platform.</li>
      </ul>

      <h2>Files</h2>
      <p>
        You can upload PDF, Word, Excel, PowerPoint, PNG, and JPG files of up to 10 MB each. Every member of a
        workspace can see and download its files, so only upload what you are comfortable sharing with that group.
        Keep your own copy of anything important.
      </p>

      <h2>Workspace owners and administrators</h2>
      <p>
        Workspace owners decide who is in their workspace and can rename or archive it. Administrators manage
        accounts and may deactivate an account that breaks these terms.
      </p>

      <h2>No guarantees</h2>
      <p>
        The platform is provided as it is. We work to keep it running and your information safe, but we cannot
        promise it will always be available or free of errors, and we are not responsible for lost work. Keep copies
        of anything you cannot afford to lose.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        If these terms change, we will update them here and change the date at the top of the page. Continuing to use
        the platform after a change means you accept the new terms.
      </p>
    </LegalLayout>
  );
}
