/**
 * SSR + SSG end-to-end check. Copied by smoke-pack.mjs into a throwaway
 * project that has the packed `baraqex` installed and a pages/ fixture.
 */
import assert from 'assert/strict';
import fs from 'fs';
import { createServer, generateStaticSite } from 'baraqex/server';

process.env.NODE_ENV = 'production';
const server = createServer({ port: 0, pagesDir: './pages', apiDir: './api', staticDir: './public' });
await server.start();
const port = server['server'].address().port;
const get = p => fetch(`http://127.0.0.1:${port}${p}`, { redirect: 'manual' });

try {
  let r = await get('/');
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /<h1>Hello &quot;SSR&quot; &lt;\/script&gt;<\/h1><p>n=2<\/p>/);
  assert.match(html, /<title>Home<\/title>/);
  const data = JSON.parse(html.match(/id="__APP_DATA__" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.props.greeting, 'Hello "SSR" </script>');

  r = await get('/blog/x?x=1');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /post:x:1/);
  r = await get('/blog/missing');
  assert.equal(r.status, 404);
  assert.match(await r.text(), /Custom 404/);
  r = await get('/blog/old');
  assert.equal(r.status, 308);
  assert.equal(r.headers.get('location'), '/blog/a');
  for (const p of ['/nope', '/../package.json', '/%2e%2e/package', '/blog/..%2f..%2fpackage']) {
    r = await get(p);
    assert.equal(r.status, 404, p);
  }
  r = await get('/robots.txt');
  assert.equal(await r.text(), 'User-agent: *');
} finally {
  await server.stop();
}

const out = await generateStaticSite({ pagesDir: './pages', outDir: './out', staticDir: './public' });
const paths = out.pages.map(p => p.path).sort();
assert.deepEqual(paths, ['/', '/404', '/blog/a', '/blog/b']);
assert.match(fs.readFileSync('out/index.html', 'utf8'), /n=2/);
assert.match(fs.readFileSync('out/blog/b/index.html', 'utf8'), /post:b/);
assert.match(fs.readFileSync('out/404.html', 'utf8'), /Custom 404/);
assert.ok(fs.existsSync('out/robots.txt'));
console.log(`smoke: SSR (status codes, redirects, 404, traversal) and SSG (${paths.length} pages) OK`);
