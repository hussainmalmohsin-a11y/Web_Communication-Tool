import { conversationName } from '../hooks/useConversations.js';

// Dashboard, section 4.7: recent conversations with unread counts.
// Uses the same live list as the Messages screen, so counts stay in step.
export default function RecentConversations({ user, convos, onOpen }) {
  const recent = convos.conversations.filter((c) => c.last_message_at).slice(0, 5);

  return (
    <section>
      <div className="section-head">
        <h3>Recent conversations</h3>
      </div>
      {recent.length === 0 ? (
        <p className="muted">No messages yet. Find someone in the Directory to start one.</p>
      ) : (
        <ul className="member-list">
          {recent.map((c) => {
            let preview = c.last_message_body ?? 'Message removed';
            if (preview === '') preview = 'Sent a file';
            return (
              <li key={c.id} className="person-row">
                <div className="file-info">
                  <button type="button" className="link" onClick={() => onOpen(c)}>
                    {conversationName(c, user)}
                  </button>
                  <p className="muted convo-preview">{preview}</p>
                </div>
                {c.unread_count > 0 && (
                  <span className="badge">
                    {c.unread_count}
                    <span className="visually-hidden"> unread</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
