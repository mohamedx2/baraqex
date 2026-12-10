import { Layout } from '../../components/Layout';
import { getTask, type Task } from '../../lib/tasks';

export async function getServerSideProps({ params }: { params: { id: string } }) {
  const task = getTask(params.id);
  if (!task) return { notFound: true };
  return { props: { task } };
}

export default function TaskPage({ task }: { task: Task }) {
  return (
    <Layout>
      <p><a href="/">← All tasks</a></p>
      <h1 id="task-title">{task.title}</h1>
      <p>Status: <strong>{task.done ? 'done' : 'open'}</strong></p>
      <p className="muted">Created {new Date(task.createdAt).toUTCString()}</p>
    </Layout>
  );
}

TaskPage.getTitle = ({ task }: { task: Task }) => `${task.title} · Baraqex Tasks`;
