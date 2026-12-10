/**
 * In-memory task store shared by API routes and pages.
 * Swap for a real database (see `baraqex/server/database`) in production.
 */
export interface Task {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
}

const tasks = new Map<string, Task>();
let nextId = 1;

export function createTask(title: string): Task {
  const task: Task = { id: String(nextId++), title, done: false, createdAt: new Date().toISOString() };
  tasks.set(task.id, task);
  return task;
}

export function listTasks(): Task[] {
  return [...tasks.values()];
}

export function getTask(id: string): Task | undefined {
  return tasks.get(id);
}

export function updateTask(id: string, patch: Partial<Pick<Task, 'title' | 'done'>>): Task | undefined {
  const task = tasks.get(id);
  if (!task) return undefined;
  Object.assign(task, patch);
  return task;
}

export function deleteTask(id: string): boolean {
  return tasks.delete(id);
}

export function validateTitle(value: unknown): string | null {
  if (typeof value !== 'string') return 'title must be a string';
  const title = value.trim();
  if (!title) return 'title is required';
  if (title.length > 200) return 'title must be at most 200 characters';
  return null;
}

// Seed data so the app isn't empty on first run
createTask('Read the Baraqex README');
createTask('Build something great');
