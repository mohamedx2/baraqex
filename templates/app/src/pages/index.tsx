import { useState } from 'baraqex';
import { Layout } from '../components/Layout';
import { listTasks, type Task } from '../lib/tasks';

export async function getServerSideProps() {
  return { props: { initialTasks: listTasks() } };
}

export default function Home({ initialTasks = [] }: { initialTasks?: Task[] }) {
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [error, setError] = useState<string>('');

  async function addTask(event: SubmitEvent) {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const title = String(new FormData(form).get('title') ?? '');
    const res = await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    const body = await res.json();
    if (!res.ok) {
      setError(body.error);
      return;
    }
    setError('');
    form.reset();
    setTasks(prev => [...prev, body.task]);
  }

  async function toggle(task: Task) {
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ done: !task.done }),
    });
    if (res.ok) {
      const { task: updated } = await res.json();
      setTasks(prev => prev.map(t => (t.id === updated.id ? updated : t)));
    }
  }

  async function remove(task: Task) {
    const res = await fetch(`/api/tasks/${task.id}`, { method: 'DELETE' });
    if (res.ok) setTasks(prev => prev.filter(t => t.id !== task.id));
  }

  const remaining = tasks.filter(t => !t.done).length;

  return (
    <Layout>
      <h1>Tasks</h1>
      <p className="muted" id="summary">{remaining} of {tasks.length} remaining</p>
      <form id="new-task" onSubmit={addTask}>
        <input name="title" placeholder="What needs doing?" aria-label="Task title" />
        <button type="submit">Add</button>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <ul className="tasks" id="task-list">
        {tasks.map(task => (
          <li className={task.done ? 'done' : ''}>
            <button className="toggle" aria-label={`Toggle ${task.title}`} onClick={() => toggle(task)}>
              {task.done ? '✓' : '○'}
            </button>
            <a href={`/tasks/${task.id}`}>{task.title}</a>
            <button className="delete" aria-label={`Delete ${task.title}`} onClick={() => remove(task)}>×</button>
          </li>
        ))}
      </ul>
    </Layout>
  );
}

Home.title = 'Tasks · Baraqex';
Home.description = 'A full-stack task manager built with Baraqex.';
