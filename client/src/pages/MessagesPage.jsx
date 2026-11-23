import { useEffect, useState } from 'react';
import Thread from '../components/Thread.jsx';
import NewConversation from '../components/NewConversation.jsx';
import { conversationName } from '../hooks/useConversations.js';

// Section 4.7: conversation list on the left, thread on the right.
// Below 768 px they become two screens (the CSS hides one at a time).
export default function MessagesPage({ user, convos, initialOpenId = null }) {
  const { conversations, error, setViewing, markRead, upsert } = convos;
  const [openId, setOpenId] = useState(initialOpenId);
  const [creating, setCreating] = useState(false);

  const open = conversations.find((c) => c.id === openId) || null;

  // Whatever is open counts as read, and new messages in it don't add to the badge.
  useEffect(() => {
    setViewing(openId);
    return () => setViewing(null);
  }, [openId, setViewing]);

  function openConversation(id) {
    setCreating(false);
    setOpenId(id);
  }

  function startNew() {
    setOpenId(null);
    setCreating(true);
  }

  function handleCreated(conversation) {
    upsert(conversation);
    openConversation(conversation.id);
  }

  const showingRight = Boolean(open) || creating;
  const peopleById = Object.fromEntries((open?.members || []).map((m) => [m.id, m.full_name]));

  return (
    <section className={showingRight ? 'messages-page has-open' : 'messages-page'}>
      <aside className="convo-pane" aria-label="Conversations">
        <div className="convo-pane-head">
          <h2>Messages</h2>
          <button type="button" onClick={startNew}>
            New
          </button>
        </div>

        {error && <p className="error">{error}</p>}

        {conversations.length === 0 ? (
          <p className="muted">No conversations yet. Press New to message someone.</p>
        ) : (
          <ul className="convo-list">
            {conversations.map((c) => {
              let preview = 'No messages yet';
              if (c.last_message_at) preview = c.last_message_body ?? 'Message removed';
              // A message with only files has empty text.
              if (preview === '') preview = 'Sent a file';
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className={c.id === openId ? 'convo-item active' : 'convo-item'}
                    aria-current={c.id === openId ? 'true' : undefined}
                    onClick={() => openConversation(c.id)}
                  >
                    <span className="convo-top">
                      <strong className="convo-name">{conversationName(c, user)}</strong>
                      {c.unread_count > 0 && (
                        <span className="badge">
                          {c.unread_count}
                          <span className="visually-hidden"> unread</span>
                        </span>
                      )}
                    </span>
                    <span className="convo-preview muted">
                      {c.type === 'workspace' && <span className="tag">workspace</span>} {preview}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <div className="thread-pane">
        {creating && (
          <NewConversation user={user} onCreated={handleCreated} onCancel={() => setCreating(false)} />
        )}

        {!creating && open && (
          <>
            <div className="thread-head">
              <button type="button" className="link back-to-list" onClick={() => setOpenId(null)}>
                All conversations
              </button>
              <h3>{conversationName(open, user)}</h3>
            </div>
            <Thread
              key={open.id}
              conversationId={open.id}
              workspaceId={open.type === 'workspace' ? open.workspace_id : undefined}
              user={user}
              readOnly={open.workspace_archived}
              readOnlyText="This workspace is archived, so its chat is read-only."
              peopleById={peopleById}
              onRead={() => markRead(open.id)}
            />
          </>
        )}

        {!showingRight && <p className="muted pick-one">Pick a conversation, or press New to start one.</p>}
      </div>
    </section>
  );
}
