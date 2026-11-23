// One place for "who can do what" (FR-AUTH-06). REST routes and socket
// handlers both call these, so the two can never disagree.
//
// These are pure functions on purpose: they take the user and the facts
// we already loaded from the database and return true or false. That
// makes them easy to unit test without a database.

const isAdmin = (user) => user?.system_role === 'admin';

// membership is the user's workspace_members row, or null if they aren't in it
function canViewWorkspace(user, membership) {
  return isAdmin(user) || Boolean(membership);
}

function canManageWorkspace(user, membership) {
  return isAdmin(user) || membership?.role === 'owner';
}

// FR-WS-02 and FR-WS-04: owners (and admins) add and remove members,
// but an archived workspace is read-only, so nobody changes it.
function canManageMembers(user, membership, workspace) {
  if (workspace?.archived) return false;
  return canManageWorkspace(user, membership);
}

// Renaming or editing the description. Blocked while archived, since an
// archived workspace is read-only (FR-WS-04).
function canEditWorkspace(user, membership, workspace) {
  if (workspace?.archived) return false;
  return canManageWorkspace(user, membership);
}

// Archiving and unarchiving. Not blocked by the archived flag itself,
// otherwise nobody could ever unarchive.
function canArchiveWorkspace(user, membership) {
  return canManageWorkspace(user, membership);
}

function canPostInWorkspace(user, membership, workspace) {
  if (workspace?.archived) return false;
  return Boolean(membership);
}

// FR-TSK-02: any member can add a task, unless the workspace is archived.
function canCreateTask(user, membership, workspace) {
  return canPostInWorkspace(user, membership, workspace);
}

// FR-TSK-08: creator, assignee, or a workspace owner.
// workspace is optional so older callers keep working; when given, an
// archived workspace blocks the change (FR-WS-04).
function canEditTask(user, task, membership, workspace) {
  if (!membership || workspace?.archived) return false;
  return (
    task.created_by === user.id ||
    task.assignee_id === user.id ||
    membership.role === 'owner'
  );
}

// Deleting is narrower than editing: the assignee can't delete.
function canDeleteTask(user, task, membership, workspace) {
  if (!membership || workspace?.archived) return false;
  return task.created_by === user.id || membership.role === 'owner';
}

// FR-FIL-03: only workspace members see and download its files. Admins
// get no exception here, same as messages.
function canUseFiles(user, membership) {
  return Boolean(membership);
}

// FR-FIL-04: the uploader or a workspace owner. Not in an archived workspace.
function canDeleteFile(user, file, membership, workspace) {
  if (!membership || workspace?.archived) return false;
  return file.uploader_id === user.id || membership.role === 'owner';
}

// FR-MSG-05: only participants can read or send. Admins get no exception
// here, since messages are private.
function canUseConversation(user, participant) {
  return Boolean(participant);
}

// Sending is reading plus one more rule: the chat of an archived
// workspace is read-only, like the rest of that workspace (FR-WS-04).
function canSendMessage(user, participant, conversation) {
  if (conversation?.workspace_archived) return false;
  return canUseConversation(user, participant);
}

// FR-MSG-07: only your own messages, only while you're still in the
// conversation, and not once deleted or in an archived workspace chat.
function canChangeMessage(user, message, participant, conversation) {
  if (!canSendMessage(user, participant, conversation)) return false;
  return message.sender_id === user.id && !message.deleted_at;
}

module.exports = {
  isAdmin,
  canViewWorkspace,
  canManageWorkspace,
  canManageMembers,
  canEditWorkspace,
  canArchiveWorkspace,
  canPostInWorkspace,
  canCreateTask,
  canEditTask,
  canDeleteTask,
  canUseFiles,
  canDeleteFile,
  canUseConversation,
  canSendMessage,
  canChangeMessage,
};
