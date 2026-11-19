import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useReconnect, useSocketEvent } from '../socket.js';
import { PRIORITIES, STATUSES, formatDue, isOverdue, sortTasks, taskRights } from '../tasks.js';
import TaskPanel from './TaskPanel.jsx';

const PRIORITY_LABEL = Object.fromEntries(PRIORITIES.map((p) => [p.id, p.label]));

// The workspace Board tab (FR-TSK-01 to 06).
export default function TaskBoard({ workspace, members, user }) {
  const [tasks, setTasks] = useState(null); // null while loading
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [panel, setPanel] = useState(null); // null, 'new', or a task id
  const [dragId, setDragId] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);

  const load = useCallback(() => {
    return api(`/workspaces/${workspace.id}/tasks`)
      .then((data) => {
        setTasks(data.tasks);
        setError('');
      })
      .catch((err) => setError(err.message));
  }, [workspace.id]);

  useEffect(() => {
    load();
  }, [load]);

  // Anything that happened while the connection was down.
  useReconnect(load);

  // Adds or replaces one task, by id.
  const upsert = useCallback((task) => {
    setTasks((list) => (list ? [...list.filter((t) => t.id !== task.id), task] : list));
  }, []);

  // FR-TSK-05: other people's changes show up live.
  useSocketEvent('task:created', (e) => e.workspaceId === workspace.id && upsert(e.task));
  useSocketEvent('task:updated', (e) => e.workspaceId === workspace.id && upsert(e.task));
  useSocketEvent('task:deleted', (e) => {
    if (e.workspaceId === workspace.id) setTasks((list) => list?.filter((t) => t.id !== e.taskId));
  });
  // A removed member's tasks get unassigned on the server, so fetch again.
  useSocketEvent('member:removed', (e) => e.workspaceId === workspace.id && load());

  const newRights = taskRights(null, workspace, user);

  async function moveTask(task, status) {
    if (task.status === status) return;
    setNotice('');
    setError('');
    // Optimistic: move the card now, fix it up if the server says no.
    upsert({ ...task, status });
    try {
      const data = await api(`/tasks/${task.id}`, {
        method: 'PATCH',
        body: { status, updatedAt: task.updated_at },
      });
      upsert(data.task);
    } catch (err) {
      if (err.status === 409 && err.data.task) {
        // UC-05: refresh the card and say why it jumped.
        upsert(err.data.task);
        setNotice(err.message);
      } else if (err.status === 404) {
        setTasks((list) => list.filter((t) => t.id !== task.id));
        setNotice(err.message);
      } else {
        upsert(task);
        setError(err.message);
      }
    }
  }

  // Native HTML drag and drop. The column has to call preventDefault in
  // onDragOver, otherwise the browser treats it as "can't drop here".
  function handleDrop(e, status) {
    e.preventDefault();
    setDropTarget(null);
    const id = Number(e.dataTransfer.getData('text/plain'));
    const task = tasks.find((t) => t.id === id);
    if (task) moveTask(task, status);
  }

  if (error && !tasks) return <p className="error">Could not load the board: {error}</p>;
  if (!tasks) return <p className="muted">Loading board...</p>;

  const openTask = typeof panel === 'number' ? tasks.find((t) => t.id === panel) : null;

  return (
    <div className="board-wrap">
      <div className="section-head">
        <h3>
          {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
        </h3>
        {newRights.canCreate && <button onClick={() => setPanel('new')}>Add task</button>}
      </div>

      {workspace.archived && <p className="muted">This workspace is archived, so its tasks are read-only.</p>}
      {notice && (
        <p className="banner" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="board">
        {STATUSES.map((column) => {
          const cards = sortTasks(tasks.filter((t) => t.status === column.id));
          return (
            <section
              key={column.id}
              className={dropTarget === column.id ? 'column drop-here' : 'column'}
              aria-labelledby={`col-${column.id}`}
              onDragOver={(e) => {
                if (dragId === null) return;
                e.preventDefault();
                setDropTarget(column.id);
              }}
              onDragLeave={(e) => {
                // Only clear when leaving the column itself, not moving between its cards.
                if (!e.currentTarget.contains(e.relatedTarget)) setDropTarget(null);
              }}
              onDrop={(e) => handleDrop(e, column.id)}
            >
              <h4 id={`col-${column.id}`} className="column-head">
                {column.label} <span className="muted">{cards.length}</span>
              </h4>

              <ul className="cards">
                {cards.map((task) => {
                  const rights = taskRights(task, workspace, user);
                  const overdue = isOverdue(task);
                  return (
                    <li
                      key={task.id}
                      className={['card', overdue && 'overdue', dragId === task.id && 'dragging']
                        .filter(Boolean)
                        .join(' ')}
                      draggable={rights.canEdit}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', String(task.id));
                        e.dataTransfer.effectAllowed = 'move';
                        setDragId(task.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setDropTarget(null);
                      }}
                    >
                      <button type="button" className="card-title" onClick={() => setPanel(task.id)}>
                        {task.title}
                      </button>

                      <div className="card-meta">
                        <span className={`tag priority-${task.priority}`}>{PRIORITY_LABEL[task.priority]} priority</span>
                        {task.due_date && (
                          <span className={overdue ? 'due overdue-text' : 'due muted'}>
                            {/* Words, not only color, mark it overdue (section 4.7). */}
                            {overdue ? 'Overdue: ' : 'Due '}
                            {formatDue(task.due_date)}
                          </span>
                        )}
                      </div>
                      <p className="muted card-assignee">{task.assignee_name || 'Unassigned'}</p>

                      {/* FR-TSK-04: a menu for touch screens and keyboards, where dragging doesn't work. */}
                      {rights.canEdit && (
                        <>
                          <label htmlFor={`move-${task.id}`} className="visually-hidden">
                            Move {task.title} to
                          </label>
                          <select
                            id={`move-${task.id}`}
                            className="move-select"
                            value={task.status}
                            onChange={(e) => moveTask(task, e.target.value)}
                          >
                            {STATUSES.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.id === task.status ? s.label : `Move to ${s.label}`}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      {panel !== null && (panel === 'new' || openTask) && (
        <TaskPanel
          key={panel}
          task={openTask}
          workspace={workspace}
          members={members}
          user={user}
          rights={taskRights(openTask, workspace, user)}
          onSaved={upsert}
          onDeleted={(id) => setTasks((list) => list.filter((t) => t.id !== id))}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}
