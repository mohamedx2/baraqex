/**
 * End-to-end tests: build the app, run the production server (`baraqex start`)
 * and exercise pages, API routes and static export over real HTTP.
 *
 *   npm test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const CLI = path.resolve('node_modules/baraqex/bin/baraqex.js');
let server;
let base;

const freePort = () =>
  new Promise(resolve => {
    const s = createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function waitFor(url, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`Server did not become healthy: ${url}`);
}

const get = (p, init) => fetch(base + p, { redirect: 'manual', ...init });
const json = (method, p, body) =>
  get(p, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

before(async () => {
  execFileSync(process.execPath, [CLI, 'build'], { stdio: 'inherit' });
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [CLI, 'start', '--port', String(port)], {
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await waitFor(`${base}/healthz`);
});

after(() => server?.kill());

test('health check', async () => {
  const res = await get('/healthz');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('home page is server-rendered with data, context and hydration assets', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<title>Tasks · Baraqex<\/title>/);
  assert.match(html, /Read the Baraqex README/);
  assert.match(html, /<a class="brand" href="\/">Baraqex Tasks<\/a>/, 'context Provider value rendered');
  assert.match(html, /<script src="\/_baraqex\/client.js" type="module" defer>/);
  assert.match(html, /<link rel="stylesheet" href="\/styles.css">/);
  const data = JSON.parse(html.match(/id="__APP_DATA__" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.ok(Array.isArray(data.props.initialTasks));
});

test('static assets and client bundle are served', async () => {
  assert.equal((await get('/styles.css')).status, 200);
  assert.equal((await get('/robots.txt')).status, 200);
  const js = await get('/_baraqex/client.js');
  assert.equal(js.status, 200);
  assert.match(await js.text(), /hydrat/);
});

test('API: full task lifecycle', async () => {
  let res = await json('GET', '/api/tasks');
  assert.equal(res.status, 200);
  const before = (await res.json()).tasks.length;

  res = await json('POST', '/api/tasks', { title: '  Ship it  ' });
  assert.equal(res.status, 201);
  const { task } = await res.json();
  assert.equal(task.title, 'Ship it');
  assert.equal(task.done, false);

  res = await json('PATCH', `/api/tasks/${task.id}`, { done: true });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).task.done, true);

  res = await json('GET', `/api/tasks/${task.id}`);
  assert.equal((await res.json()).task.done, true);

  // SSR page reflects API changes
  const page = await (await get(`/tasks/${task.id}`)).text();
  assert.match(page, /<h1 id="task-title">Ship it<\/h1>/);
  assert.match(page, /<title>Ship it · Baraqex Tasks<\/title>/);

  res = await json('DELETE', `/api/tasks/${task.id}`);
  assert.equal(res.status, 204);
  res = await json('GET', '/api/tasks');
  assert.equal((await res.json()).tasks.length, before);
});

test('API: validation and errors', async () => {
  let res = await json('POST', '/api/tasks', { title: '   ' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'title is required');
  res = await json('PATCH', '/api/tasks/1', { done: 'yes' });
  assert.equal(res.status, 400);
  res = await json('GET', '/api/tasks/9999');
  assert.equal(res.status, 404);
  res = await get('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /json/);
});

test('pages: dynamic routes, not found and traversal', async () => {
  let res = await get('/blog/hello-baraqex');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<h1>Hello, Baraqex<\/h1>/);

  res = await get('/tasks/9999');
  assert.equal(res.status, 404);
  assert.match(await res.text(), /Page not found/);

  for (const p of ['/nope', '/../package.json', '/%2e%2e/package.json', '/blog/..%2f..%2fpackage']) {
    res = await get(p);
    assert.equal(res.status, 404, p);
  }
});

test('static export writes every static page', async () => {
  const out = path.resolve('out-test');
  const log = execFileSync(process.execPath, [CLI, 'export', '--out', out], { encoding: 'utf8' });
  try {
    for (const f of ['about/index.html', 'blog/hello-baraqex/index.html', 'blog/static-export/index.html', '404.html', 'styles.css', '_baraqex/client.js']) {
      assert.ok(fs.existsSync(path.join(out, f)), `missing ${f}`);
    }
    // Pages that need a server (getServerSideProps) are skipped, and the CLI says so
    assert.ok(!fs.existsSync(path.join(out, 'index.html')));
    assert.ok(!fs.existsSync(path.join(out, 'tasks')));
    assert.match(log, /skipped \/: uses getServerSideProps/);
    assert.match(fs.readFileSync(path.join(out, 'blog/static-export/index.html'), 'utf8'), /Static export/);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
