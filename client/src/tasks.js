// Shared task helpers for the board, the task panel, and My Tasks.

// FR-TSK-01: the four columns, in order.
export const STATUSES = [
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'in_review', label: 'In Review' },
  { id: 'done', label: 'Done' },
];

export const PRIORITIES = [
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
];

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

// Today as 'YYYY-MM-DD' in the user's own time zone, to compare with
// due dates (which the server sends as that same plain text).
export function todayText() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// FR-TSK-06: past its due date and not Done. 'YYYY-MM-DD' strings sort
// the same way as the dates they stand for, so a plain < works.
export function isOverdue(task) {
  return Boolean(task.due_date) && task.status !== 'done' && task.due_date < todayText();
}

// "Dec 1". Built from the parts, not new Date('2026-12-01'), which
// JavaScript reads as UTC midnight and can show as the day before.
export function formatDue(dateText) {
  const [y, m, d] = dateText.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// Same order as the server: due date (none last), then priority, then oldest.
// Used to keep a column in order after live changes.
export function sortTasks(list) {
  return [...list].sort((a, b) => {
    if (a.due_date !== b.due_date) {
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date < b.due_date ? -1 : 1;
    }
    if (a.priority !== b.priority) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
    return a.id - b.id;
  });
}

// Which buttons to show (FR-TSK-08). The server makes the real decision.
export function taskRights(task, workspace, user) {
  const member = Boolean(workspace.role);
  const open = member && !workspace.archived;
  const owner = workspace.role === 'owner';
  const creator = task?.created_by === user.id;
  return {
    canCreate: open,
    canEdit: open && Boolean(task) && (creator || task.assignee_id === user.id || owner),
    canDelete: open && Boolean(task) && (creator || owner),
  };
}
