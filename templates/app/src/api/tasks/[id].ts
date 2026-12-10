import { deleteTask, getTask, updateTask, validateTitle } from '../../lib/tasks';

export function get(req: any, res: any) {
  const task = getTask(req.params.id);
  if (!task) return res.status(404).json({ error: 'task not found' });
  res.json({ task });
}

export function patch(req: any, res: any) {
  const { title, done } = req.body ?? {};
  if (title !== undefined) {
    const error = validateTitle(title);
    if (error) return res.status(400).json({ error });
  }
  if (done !== undefined && typeof done !== 'boolean') {
    return res.status(400).json({ error: 'done must be a boolean' });
  }
  const task = updateTask(req.params.id, {
    ...(title !== undefined ? { title: title.trim() } : {}),
    ...(done !== undefined ? { done } : {}),
  });
  if (!task) return res.status(404).json({ error: 'task not found' });
  res.json({ task });
}

// `delete` is a reserved word, so export it by name
function remove(req: any, res: any) {
  if (!deleteTask(req.params.id)) return res.status(404).json({ error: 'task not found' });
  res.status(204).end();
}
export { remove as delete };
