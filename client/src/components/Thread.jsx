import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useConnectionLost, useReconnect, useSocket, useSocketEvent } from '../socket.js';
import { useChatAttachments } from '../hooks/useChatAttachments.js';
import { ACCEPT, formatBytes } from '../files.js';

// One conversation: history, live messages, and the box to write in.
// Used by the Messages screen and by a workspace's Chat tab. Parents give
// it key={conversationId}, so switching conversations starts fresh.

const MAX_LENGTH = 4000; // same limit the server enforces
const TYPING_SEND_EVERY_MS = 3000; // don't flood the server while someone types
const TYPING_SHOWN_MS = 4000; // hide "is typing" after this much quiet

function formatTime(iso) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// The server sends pages newest first, but the thread reads top to bottom,
// oldest first. Merging by id means a message that arrives twice (once as
// the send reply, once as the live event) only shows once.
function mergeMessages(current, incoming) {
  const byId = new Map(current.map((m) => [m.id, m]));
  incoming.forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => {
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
    return a.id - b.id;
  });
}

function typingText(ids, names) {
  const first = ids.map((id) => (names[id] || 'Someone').split(' ')[0]);
  if (first.length === 0) return '';
  if (first.length === 1) return `${first[0]} is typing...`;
  if (first.length === 2) return `${first[0]} and ${first[1]} are typing...`;
  return 'Several people are typing...';
}

// Download links for a message's files. Same membership check as the Files tab.
function MessageFiles({ files }) {
  if (!files?.length) return null;
  return (
    <ul className="msg-files">
      {files.map((f) => (
        <li key={f.id ?? f.filename}>
          {f.id ? (
            <a href={`/api/files/${f.id}`} download={f.filename}>
              {f.filename}
            </a>
          ) : (
            <span>{f.filename}</span>
          )}{' '}
          <span className="muted">{formatBytes(f.size_bytes)}</span>
        </li>
      ))}
    </ul>
  );
}

// workspaceId is set only for a workspace chat, the one kind that can carry files.
export default function Thread({ conversationId, workspaceId, user, readOnly, readOnlyText, peopleById, onRead }) {
  const socket = useSocket();
  const connectionLost = useConnectionLost();
  const files = useChatAttachments(workspaceId);

  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  // Messages on their way to the server. They show right away, greyed out,
  // and turn into real messages when the server confirms (UC-03).
  const [pending, setPending] = useState([]);
  const [draft, setDraft] = useState('');
  const [typers, setTypers] = useState({}); // userId -> when we last heard they were typing
  // FR-MSG-07: the message being edited (and its text), or waiting on "delete?"
  const [editing, setEditing] = useState(null); // { id, text }
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const listRef = useRef(null);
  const stickToBottom = useRef(true); // follow new messages unless the user scrolled up
  const restoreScroll = useRef(null); // keeps your place after loading older messages
  const lastTypingSent = useRef(0);
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Names for "is typing": people we were given, plus anyone who has
  // posted here. Workspace channels don't come with a member list.
  const names = { ...Object.fromEntries(messages.map((m) => [m.sender_id, m.sender_name])), ...peopleById };

  // First page (FR-MSG-04).
  useEffect(() => {
    let stale = false;
    api(`/conversations/${conversationId}/messages`)
      .then((data) => {
        if (stale) return;
        setMessages(mergeMessages([], data.messages));
        setHasMore(data.hasMore);
      })
      .catch((err) => !stale && setError(err.message))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [conversationId]);

  // useLayoutEffect runs after React updates the page but before the
  // browser paints, so scroll changes happen without a visible jump.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (restoreScroll.current) {
      const { height, top } = restoreScroll.current;
      el.scrollTop = top + (el.scrollHeight - height);
      restoreScroll.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, pending]);

  function handleScroll() {
    const el = listRef.current;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function loadOlder() {
    const oldest = messages[0];
    if (!oldest) return;
    const el = listRef.current;
    setLoadingOlder(true);
    try {
      const data = await api(`/conversations/${conversationId}/messages?before=${oldest.id}`);
      restoreScroll.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages((current) => mergeMessages(current, data.messages));
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingOlder(false);
    }
  }

  // Live messages (FR-MSG-03).
  useSocketEvent('message:new', (message) => {
    if (message.conversation_id !== conversationId) return;
    setMessages((current) => mergeMessages(current, [message]));
    if (message.sender_id !== user.id) {
      // They sent something, so they've stopped typing. And it's on screen, so it's read.
      setTypers(({ [message.sender_id]: _gone, ...rest }) => rest);
      onRead?.();
    }
  });

  // After a dropped connection, fetch whatever arrived in the gap (FR-MSG-09).
  // Pages come newest first, so the next "after" is the first one in each page.
  useReconnect(async () => {
    let after = messagesRef.current.at(-1)?.id;
    if (!after) return;
    try {
      for (;;) {
        const data = await api(`/conversations/${conversationId}/messages?after=${after}`);
        setMessages((current) => mergeMessages(current, data.messages));
        if (!data.hasMore || data.messages.length === 0) break;
        after = data.messages[0].id;
      }
      onRead?.();
    } catch (err) {
      setError(err.message);
    }
  });

  // FR-MSG-07: someone edited or deleted a message here.
  useSocketEvent('message:updated', (message) => {
    if (message.conversation_id === conversationId) setMessages((current) => mergeMessages(current, [message]));
  });

  async function saveEdit() {
    setError('');
    try {
      const data = await api(`/messages/${editing.id}`, { method: 'PATCH', body: { body: editing.text } });
      setMessages((current) => mergeMessages(current, [data.message]));
      setEditing(null);
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteMessage(id) {
    setError('');
    try {
      const data = await api(`/messages/${id}`, { method: 'DELETE' });
      setMessages((current) => mergeMessages(current, [data.message]));
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmDeleteId(null);
    }
  }

  // FR-MSG-08
  useSocketEvent('typing:start', (event) => {
    if (event.conversationId !== conversationId || event.userId === user.id) return;
    setTypers((current) => ({ ...current, [event.userId]: Date.now() }));
  });

  // While anyone shows as typing, check once a second and drop the quiet ones.
  useEffect(() => {
    if (Object.keys(typers).length === 0) return undefined;
    const timer = setTimeout(() => {
      const now = Date.now();
      setTypers((current) =>
        Object.fromEntries(Object.entries(current).filter(([, at]) => now - at < TYPING_SHOWN_MS)),
      );
    }, 1000);
    return () => clearTimeout(timer);
  }, [typers]);

  function handleDraftChange(e) {
    setDraft(e.target.value);
    const now = Date.now();
    if (socket && now - lastTypingSent.current > TYPING_SEND_EVERY_MS) {
      lastTypingSent.current = now;
      socket.emit('typing:start', { conversationId });
    }
  }

  // attached: files already uploaded, as { id, filename, size_bytes }.
  async function send(text, attached = []) {
    const tempId = `pending-${Date.now()}-${Math.random()}`;
    setPending((current) => [...current, { tempId, body: text, attached, status: 'sending' }]);
    stickToBottom.current = true;

    const payload = { body: text, attachmentIds: attached.map((f) => f.id) };
    try {
      let result;
      if (socket) {
        // If the connection is down, Socket.IO holds this and sends it once
        // it reconnects, so the message just stays "Sending..." until then.
        result = await socket.emitWithAck('message:send', { conversationId, ...payload });
        if (result.error) throw new Error(result.error);
      } else {
        // No socket yet (the first moment after login): use the REST fallback.
        result = await api(`/conversations/${conversationId}/messages`, { method: 'POST', body: payload });
      }
      setMessages((current) => mergeMessages(current, [result.message]));
      setPending((current) => current.filter((p) => p.tempId !== tempId));
    } catch (err) {
      setPending((current) =>
        current.map((p) => (p.tempId === tempId ? { ...p, status: 'failed', error: err.message } : p)),
      );
    }
  }

  const canSend = (draft.trim() || files.ready.length > 0) && !files.busy;

  function handleSubmit(e) {
    e.preventDefault();
    if (!canSend) return;
    const attached = files.ready.map((f) => ({ id: f.id, filename: f.filename, size_bytes: f.size }));
    setDraft('');
    files.clear();
    send(draft.trim(), attached);
  }

  // Enter sends, Shift+Enter adds a new line. isComposing skips Enter
  // presses that only confirm a character in an input method (e.g. Chinese).
  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) handleSubmit(e);
  }

  function retry(item) {
    setPending((current) => current.filter((p) => p.tempId !== item.tempId));
    send(item.body, item.attached);
  }

  function discard(item) {
    setPending((current) => current.filter((p) => p.tempId !== item.tempId));
  }

  const typing = typingText(Object.keys(typers), names);

  return (
    <div className="thread">
      <div className="thread-scroll" ref={listRef} onScroll={handleScroll}>
        {hasMore && (
          <button type="button" className="link older" onClick={loadOlder} disabled={loadingOlder}>
            {loadingOlder ? 'Loading...' : 'Load older messages'}
          </button>
        )}
        {loading && <p className="muted">Loading messages...</p>}
        {!loading && messages.length === 0 && pending.length === 0 && (
          <p className="muted thread-empty">No messages yet.</p>
        )}

        {/* role="log" tells screen readers this is a running list, so they
            read out new messages as they arrive. */}
        <ol className="message-list" role="log" aria-label="Messages">
          {messages.map((m, i) => {
            const mine = m.sender_id === user.id;
            const showName = i === 0 || messages[i - 1].sender_id !== m.sender_id;
            return (
              <li key={m.id} className={mine ? 'message mine' : 'message'}>
                {showName && <span className="sender">{mine ? 'You' : m.sender_name}</span>}
                {editing?.id === m.id ? (
                  <div className="edit-box">
                    <label htmlFor={`edit-${m.id}`} className="visually-hidden">
                      Edit message
                    </label>
                    <textarea
                      id={`edit-${m.id}`}
                      rows={2}
                      maxLength={MAX_LENGTH}
                      value={editing.text}
                      onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditing(null);
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          saveEdit();
                        }
                      }}
                      autoFocus
                    />
                    <span className="msg-actions">
                      <button type="button" className="link" onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                      <button type="button" className="link" onClick={saveEdit}>
                        Save
                      </button>
                    </span>
                  </div>
                ) : (
                  /* A message can be only files, so skip the empty text bubble. */
                  (m.body || m.deleted_at) && (
                    <div className="bubble">
                      {m.deleted_at ? <em className="muted">This message was removed.</em> : m.body}
                    </div>
                  )
                )}
                <MessageFiles files={m.attachments} />
                <span className="msg-meta">
                  <time className="muted" dateTime={m.created_at}>
                    {formatTime(m.created_at)}
                    {m.edited_at && !m.deleted_at ? ' (edited)' : ''}
                  </time>
                  {/* FR-MSG-07: your own messages, while the chat is open for changes */}
                  {mine && !m.deleted_at && !readOnly && editing?.id !== m.id && (
                    <span className="msg-actions">
                      {confirmDeleteId === m.id ? (
                        <>
                          <span className="muted">Delete this message?</span>
                          <button type="button" className="link" onClick={() => setConfirmDeleteId(null)}>
                            No
                          </button>
                          <button type="button" className="link danger-text" onClick={() => deleteMessage(m.id)}>
                            Yes, delete
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="link"
                            onClick={() => setEditing({ id: m.id, text: m.body })}
                            aria-label="Edit this message"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="link"
                            onClick={() => setConfirmDeleteId(m.id)}
                            aria-label="Delete this message"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </span>
                  )}
                </span>
              </li>
            );
          })}

          {pending.map((p) => (
            <li key={p.tempId} className={`message mine ${p.status}`}>
              {p.body && <div className="bubble">{p.body}</div>}
              <MessageFiles files={p.attached} />
              {p.status === 'sending' ? (
                <span className="muted">Sending...</span>
              ) : (
                <span className="send-failed">
                  <span className="error-text">Not sent: {p.error}</span>
                  <button type="button" className="link" onClick={() => retry(p)}>
                    Try again
                  </button>
                  <button type="button" className="link" onClick={() => discard(p)}>
                    Discard
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>

      <p className="typing muted" aria-live="polite">
        {typing}
      </p>

      {connectionLost && (
        <p className="banner" role="status">
          Connection lost. Reconnecting... Anything you send now goes out once it's back.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {readOnly ? (
        <p className="muted read-only">{readOnlyText}</p>
      ) : (
        <form className="composer" onSubmit={handleSubmit}>
          {files.items.length > 0 && (
            <ul className="chips composer-files" aria-label="Files to send">
              {files.items.map((f) => (
                <li key={f.key} className={f.status === 'error' ? 'chip chip-error' : 'chip'}>
                  {f.filename}
                  {f.status === 'uploading' && <span className="muted"> uploading...</span>}
                  {f.status === 'error' && <span className="error-text"> {f.error}</span>}
                  <button
                    type="button"
                    className="chip-remove"
                    onClick={() => files.remove(f.key)}
                    aria-label={`Remove ${f.filename}`}
                  >
                    x
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Only workspace chats take files (FR-FIL-01). The label works as
              the button and opens the file picker. */}
          {workspaceId && (
            <div className="attach">
              <label htmlFor={`attach-${conversationId}`} className="attach-button" title="Attach files">
                Attach
              </label>
              <input
                id={`attach-${conversationId}`}
                type="file"
                multiple
                accept={ACCEPT}
                className="visually-hidden"
                onChange={(e) => {
                  files.add(e.target.files);
                  e.target.value = ''; // so the same file can be picked again
                }}
              />
            </div>
          )}

          <label htmlFor={`composer-${conversationId}`} className="visually-hidden">
            Message
          </label>
          <textarea
            id={`composer-${conversationId}`}
            rows={2}
            value={draft}
            onChange={handleDraftChange}
            onKeyDown={handleKeyDown}
            maxLength={MAX_LENGTH}
            placeholder="Write a message"
            title="Enter sends. Shift+Enter starts a new line."
          />
          <div className="composer-side">
            <button type="submit" disabled={!canSend}>
              Send
            </button>
            {draft.length > MAX_LENGTH - 200 && (
              <span className="muted count">
                {draft.length}/{MAX_LENGTH}
              </span>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
