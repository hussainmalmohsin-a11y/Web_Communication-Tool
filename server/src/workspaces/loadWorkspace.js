const { canViewWorkspace } = require('../permissions');
const { parseId } = require('../utils/parseId');
const workspaces = require('./workspaceRepo');

// Loads the workspace in req.params.id and the caller's membership.
// Shared by the workspace routes and the task board routes.
// Returns null when the caller shouldn't know the workspace exists.
// Outsiders get 404, not 403, so they can't find out which workspaces exist.
async function loadWorkspace(req) {
  const id = parseId(req.params.id);
  if (!id) return null;

  const workspace = await workspaces.findById(id);
  if (!workspace) return null;

  const membership = await workspaces.getMembership(id, req.user.id);
  if (!canViewWorkspace(req.user, membership)) return null;

  return { workspace, membership };
}

module.exports = { loadWorkspace };
