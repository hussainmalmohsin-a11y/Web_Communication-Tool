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

module.exports = { joinRooms, leaveRooms };
