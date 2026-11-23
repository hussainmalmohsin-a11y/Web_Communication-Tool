const p = require('../src/permissions');

const alice = { id: 1, system_role: 'standard' };
const bob = { id: 2, system_role: 'standard' };
const admin = { id: 9, system_role: 'admin' };

const owner = { role: 'owner' };
const member = { role: 'member' };

describe('workspace permissions', () => {
  test('members can view, outsiders cannot', () => {
    expect(p.canViewWorkspace(alice, member)).toBe(true);
    expect(p.canViewWorkspace(alice, null)).toBe(false);
  });

  test('admins can view any workspace', () => {
    expect(p.canViewWorkspace(admin, null)).toBe(true);
  });

  test('only owners and admins manage a workspace', () => {
    expect(p.canManageWorkspace(alice, owner)).toBe(true);
    expect(p.canManageWorkspace(alice, member)).toBe(false);
    expect(p.canManageWorkspace(admin, null)).toBe(true);
  });

  test('nobody posts in an archived workspace', () => {
    expect(p.canPostInWorkspace(alice, member, { archived: false })).toBe(true);
    expect(p.canPostInWorkspace(alice, owner, { archived: true })).toBe(false);
  });
});

describe('member management', () => {
  test('owners and admins manage members of an active workspace', () => {
    const active = { archived: false };
    expect(p.canManageMembers(alice, owner, active)).toBe(true);
    expect(p.canManageMembers(admin, null, active)).toBe(true);
    expect(p.canManageMembers(alice, member, active)).toBe(false);
    expect(p.canManageMembers(alice, null, active)).toBe(false);
  });

  test('nobody changes members of an archived workspace', () => {
    const archived = { archived: true };
    expect(p.canManageMembers(alice, owner, archived)).toBe(false);
    expect(p.canManageMembers(admin, null, archived)).toBe(false);
  });
});

describe('editing and archiving a workspace', () => {
  const active = { archived: false };
  const archived = { archived: true };

  test('owners and admins edit an active workspace, members cannot', () => {
    expect(p.canEditWorkspace(alice, owner, active)).toBe(true);
    expect(p.canEditWorkspace(admin, null, active)).toBe(true);
    expect(p.canEditWorkspace(alice, member, active)).toBe(false);
  });

  test('nobody edits an archived workspace', () => {
    expect(p.canEditWorkspace(alice, owner, archived)).toBe(false);
    expect(p.canEditWorkspace(admin, null, archived)).toBe(false);
  });

  test('owners and admins can archive and unarchive, members cannot', () => {
    expect(p.canArchiveWorkspace(alice, owner)).toBe(true);
    expect(p.canArchiveWorkspace(admin, null)).toBe(true);
    expect(p.canArchiveWorkspace(alice, member)).toBe(false);
    expect(p.canArchiveWorkspace(alice, null)).toBe(false);
  });
});

describe('task permissions', () => {
  const task = { created_by: alice.id, assignee_id: bob.id };

  test('creator, assignee and owner can edit', () => {
    expect(p.canEditTask(alice, task, member)).toBe(true);
    expect(p.canEditTask(bob, task, member)).toBe(true);
    expect(p.canEditTask({ id: 3 }, task, owner)).toBe(true);
  });

  test('a regular member who is not involved cannot edit', () => {
    expect(p.canEditTask({ id: 3 }, task, member)).toBe(false);
  });

  test('assignee can edit but not delete', () => {
    expect(p.canDeleteTask(bob, task, member)).toBe(false);
    expect(p.canDeleteTask(alice, task, member)).toBe(true);
  });

  test('members create tasks, but not in an archived workspace', () => {
    expect(p.canCreateTask(alice, member, { archived: false })).toBe(true);
    expect(p.canCreateTask(alice, null, { archived: false })).toBe(false);
    expect(p.canCreateTask(alice, owner, { archived: true })).toBe(false);
  });

  test('nobody edits or deletes tasks in an archived workspace', () => {
    expect(p.canEditTask(alice, task, owner, { archived: true })).toBe(false);
    expect(p.canDeleteTask(alice, task, owner, { archived: true })).toBe(false);
  });

  test('someone removed from the workspace loses access', () => {
    expect(p.canEditTask(alice, task, null)).toBe(false);
    expect(p.canDeleteTask(alice, task, null)).toBe(false);
  });
});

describe('file and conversation permissions', () => {
  test('only members use files, admins included; archived blocks deleting', () => {
    expect(p.canUseFiles(alice, member)).toBe(true);
    expect(p.canUseFiles(admin, null)).toBe(false);
    expect(p.canDeleteFile(bob, { uploader_id: bob.id }, member, { archived: true })).toBe(false);
  });

  test('uploader or owner can delete a file', () => {
    const file = { uploader_id: bob.id };
    expect(p.canDeleteFile(bob, file, member)).toBe(true);
    expect(p.canDeleteFile(alice, file, member)).toBe(false);
    expect(p.canDeleteFile(alice, file, owner)).toBe(true);
  });

  test('only participants use a conversation, admins included', () => {
    expect(p.canUseConversation(alice, { user_id: alice.id })).toBe(true);
    expect(p.canUseConversation(admin, null)).toBe(false);
  });

  test('only the sender changes a message, and not after deleting it', () => {
    const me = { user_id: alice.id };
    const open = { workspace_archived: false };
    expect(p.canChangeMessage(alice, { sender_id: alice.id }, me, open)).toBe(true);
    expect(p.canChangeMessage(alice, { sender_id: bob.id }, me, open)).toBe(false);
    expect(p.canChangeMessage(alice, { sender_id: alice.id, deleted_at: 'x' }, me, open)).toBe(false);
    expect(p.canChangeMessage(alice, { sender_id: alice.id }, null, open)).toBe(false);
  });

  test('participants send, except in an archived workspace chat', () => {
    const me = { user_id: alice.id };
    expect(p.canSendMessage(alice, me, { workspace_archived: false })).toBe(true);
    expect(p.canSendMessage(alice, me, { workspace_archived: true })).toBe(false);
    expect(p.canSendMessage(alice, null, { workspace_archived: false })).toBe(false);
  });
});
