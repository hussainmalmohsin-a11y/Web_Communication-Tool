import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useReconnect, useSocket, useSocketEvent } from '../socket.js';

// The conversation list with unread counts (FR-MSG-06), kept in one place
// so the nav badge, the Messages screen, and the workspace Chat tab all
// agree. It lives in HomePage and is passed down.
export function useConversations(user) {
  const socket = useSocket();
  const [conversations, setConversations] = useState([]);
  const [error, setError] = useState('');

  // Which conversation is on screen right now. A ref, not state, because
  // changing it shouldn't re-render anything. It only decides whether a
  // new message counts as unread.
  const viewingRef = useRef(null);
  // Latest list, readable from event handlers without a stale copy.
  const listRef = useRef(conversations);
  useEffect(() => {
    listRef.current = conversations;
  }, [conversations]);

  const reload = useCallback(() => {
    return api('/conversations')
      .then((data) => {
        setConversations(data.conversations);
        setError('');
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Counts may have changed while the connection was down.
  useReconnect(reload);

  // Tells the server this conversation is read, and clears its count here.
  const markRead = useCallback(
    (conversationId) => {
      setConversations((list) =>
        list.map((c) => (c.id === conversationId ? { ...c, unread_count: 0 } : c)),
      );
      socket?.emit('conversation:read', { conversationId });
    },
    [socket],
  );

  const setViewing = useCallback(
    (conversationId) => {
      viewingRef.current = conversationId;
      if (conversationId) markRead(conversationId);
    },
    [markRead],
  );

  // Adds a conversation (or moves it) to the top, e.g. one just created.
  const upsert = useCallback((conversation) => {
    setConversations((list) => [conversation, ...list.filter((c) => c.id !== conversation.id)]);
  }, []);

  useSocketEvent('message:new', (message) => {
    const known = listRef.current.some((c) => c.id === message.conversation_id);
    // Someone started a new conversation with me. Fetch it with its details.
    if (!known) {
      reload();
      return;
    }

    const countIt = message.sender_id !== user.id && viewingRef.current !== message.conversation_id;
    setConversations((list) => {
      const current = list.find((c) => c.id === message.conversation_id);
      if (!current) return list;
      const updated = {
        ...current,
        // null means deleted. '' is a real message that only has files,
        // so check for null on purpose instead of "falsy".
        last_message_body: message.body === null ? null : message.body.slice(0, 140),
        last_message_at: message.created_at,
        unread_count: current.unread_count + (countIt ? 1 : 0),
      };
      // Newest activity goes to the top, same order as the server sends.
      return [updated, ...list.filter((c) => c.id !== updated.id)];
    });
  });

  // An edit or delete can change the preview line. Fetching again is
  // simpler than working out whether it was the latest message.
  useSocketEvent('message:updated', () => reload());

  const unreadTotal = conversations.reduce((sum, c) => sum + c.unread_count, 0);

  return { conversations, error, unreadTotal, reload, markRead, setViewing, upsert };
}

// What to call a conversation in the list and the thread header.
export function conversationName(conversation, user) {
  if (conversation.title) return conversation.title;
  const others = (conversation.members || []).filter((m) => m.id !== user.id);
  if (others.length === 0) return 'Just you';
  return others.map((m) => (conversation.type === 'direct' ? m.full_name : m.full_name.split(' ')[0])).join(', ');
}
