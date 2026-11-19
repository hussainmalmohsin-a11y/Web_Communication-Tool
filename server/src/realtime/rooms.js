// Keeps people's open sockets in the right rooms when membership changes
// while they're online. Without this, someone added to a workspace would
// not get its messages until they refreshed, and someone removed would
// keep getting them.
//
// Every socket is in its owner's user:{id} room, so "all sockets of these
// users" is just those rooms. io is missing in most tests, so skip then.

function joinRooms(io, userIds, rooms) {
  if (!io) return;
  io.in(userIds.map((id) => `user:${id}`)).socketsJoin(rooms);
}

function leaveRooms(io, userIds, rooms) {
  if (!io) return;
  io.in(userIds.map((id) => `user:${id}`)).socketsLeave(rooms);
}

// Sends one event to everyone looking at a workspace (section 4.5).
function emitToWorkspace(io, workspaceId, event, payload) {
  if (!io) return;
  io.to(`workspace:${workspaceId}`).emit(event, { workspaceId, ...payload });
}

// Closes every live connection a user has, e.g. when an admin deactivates
// them. true also closes the underlying connection, not just the namespace.
function disconnectUser(io, userId) {
  if (!io) return;
  io.in(`user:${userId}`).disconnectSockets(true);
}

module.exports = { joinRooms, leaveRooms, emitToWorkspace, disconnectUser };
