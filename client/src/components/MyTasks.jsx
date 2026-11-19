import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useReconnect, useSocketEvent } from '../socket.js';
import { STATUSES, formatDue, isOverdue } from '../tasks.js';

const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.id, s.label]));

// FR-TSK-07 and the dashboard in section 4.7: my open tasks across every
// workspace, soonest due first. Done tasks are left off to keep it short.
export default function MyTasks({ onOpenWorkspace }) {
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    return api('/me/tasks')
      .then((data) => {
        setTasks(data.tasks.filter((t) => t.status !== 'done'));
        setError('');
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // I'm in every workspace room I belong to, so any task change there
  // might affect this list. Fetching again is simpler than patching it.
  useSocketEvent('task:created', load);
  useSocketEvent('task:updated', load);
  useSocketEvent('task:deleted', load);
  useReconnect(load);

  return (
    <section>
      <div className="section-head">
        <h3>My tasks</h3>
      </div>

      {error && <p className="error">Could not load your tasks: {error}</p>}
      {!error && tasks === null && <p className="muted">Loading your tasks...</p>}
      {tasks?.length === 0 && <p className="muted">Nothing assigned to you right now.</p>}

      {tasks?.length > 0 && (
        <ul className="member-list my-tasks">
          {tasks.map((t) => {
            const overdue = isOverdue(t);
            return (
              <li key={t.id} className="person-row">
                <div>
                  <button type="button" className="link" onClick={() => onOpenWorkspace(t.workspace_id)}>
                    {t.title}
                  </button>
                  <p className="muted">
                    {t.workspace_name} · {STATUS_LABEL[t.status]}
                  </p>
                </div>
                {t.due_date && (
                  <span className={overdue ? 'due overdue-text' : 'due muted'}>
                    {overdue ? 'Overdue: ' : 'Due '}
                    {formatDue(t.due_date)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
