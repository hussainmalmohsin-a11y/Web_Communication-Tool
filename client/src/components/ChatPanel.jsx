import { useEffect } from 'react';
import Thread from './Thread.jsx';

// The workspace Chat tab: the channel every workspace gets (FR-WS-05).
export default function ChatPanel({ workspace, members, user, convos }) {
  const { setViewing, markRead } = convos;
  const channelId = workspace.channel_id;

  useEffect(() => {
    setViewing(channelId);
    return () => setViewing(null);
  }, [channelId, setViewing]);

  // Admins can open any workspace (FR-WS-03), but messages stay private to
  // the people in the conversation, so the server won't show them this chat.
  if (!workspace.role) {
    return <p className="muted">You can see this workspace as an admin, but its chat is only open to members.</p>;
  }

  const peopleById = Object.fromEntries(members.map((m) => [m.id, m.full_name]));

  return (
    <div className="chat-panel">
      <Thread
        key={channelId}
        conversationId={channelId}
        workspaceId={workspace.id}
        user={user}
        readOnly={workspace.archived}
        readOnlyText="This workspace is archived, so its chat is read-only."
        peopleById={peopleById}
        onRead={() => markRead(channelId)}
      />
    </div>
  );
}
