import { createTask, listTasks, validateTitle } from '../../lib/tasks';

export function get(_req: any, res: any) {
  res.json({ tasks: listTasks() });
}

export function post(req: any, res: any) {
  const error = validateTitle(req.body?.title);
  if (error) return res.status(400).json({ error });
  res.status(201).json({ task: createTask(req.body.title.trim()) });
}
