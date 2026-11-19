import { useEffect, useState } from 'react';
import { api } from '../api.js';
import FileUpload from './FileUpload.jsx';
import FileList from './FileList.jsx';

// The workspace Files tab (FR-FIL-01 to 05). taskId, when given, limits it
// to one task's attachments; the task panel uses it that way.
export default function FilesPanel({ workspace, user, taskId = null, compact = false }) {
  const [files, setFiles] = useState(null);
  const [error, setError] = useState('');
  const isMember = Boolean(workspace.role);

  useEffect(() => {
    if (!isMember) return;
    const query = taskId ? `?taskId=${taskId}` : '';
    api(`/workspaces/${workspace.id}/files${query}`)
      .then((data) => setFiles(data.files))
      .catch((err) => setError(err.message));
  }, [workspace.id, taskId, isMember]);

  // FR-FIL-03: files are for members only, admins included.
  if (!isMember) {
    return <p className="muted">You can see this workspace as an admin, but its files are only open to members.</p>;
  }
  if (error) return <p className="error">Could not load files: {error}</p>;
  if (!files) return <p className="muted">Loading files...</p>;

  return (
    <div className={compact ? 'files-panel compact' : 'files-panel'}>
      {workspace.archived ? (
        <p className="muted">This workspace is archived, so no new files can be added.</p>
      ) : (
        <FileUpload
          workspaceId={workspace.id}
          taskId={taskId}
          label={taskId ? 'Attach a file' : 'Upload a file'}
          onUploaded={(file) => setFiles((list) => [file, ...list])}
        />
      )}
      <FileList
        files={files}
        workspace={workspace}
        user={user}
        showTask={!taskId}
        emptyText={taskId ? 'No files attached yet.' : 'No files in this workspace yet.'}
        onDeleted={(id) => setFiles((list) => list.filter((f) => f.id !== id))}
      />
    </div>
  );
}
