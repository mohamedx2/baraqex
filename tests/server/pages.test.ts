import fs from 'fs';
import os from 'os';
import path from 'path';
import { listPages, matchPage, toSegments, buildPath, pageComponentName } from '../../src/server/pages.js';
import { serializeJson, generateDocument } from '../../src/server/templates.js';

function makePages(files: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baraqex-pages-'));
  for (const f of files) {
    const full = path.join(dir, f);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, 'export default () => null;');
  }
  return dir;
}

describe('file-based page routing', () => {
  const dir = makePages([
    'index.js', 'about.js', '404.js', 'blog/index.js', 'blog/[slug].js', 'blog/new.js',
    'docs/[...path].js', '_app.js', '_private/secret.js', 'about.test.js', 'types.d.ts',
  ]);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const routes = listPages(dir);

  it('discovers routes and skips private/test/declaration files', () => {
    expect(routes.map(r => r.pattern).sort()).toEqual(
      ['/', '/404', '/about', '/blog', '/blog/[slug]', '/blog/new', '/docs/[...path]'].sort()
    );
  });

  it('matches static before dynamic routes', () => {
    expect(matchPage(routes, '/blog/new')!.route.pattern).toBe('/blog/new');
    expect(matchPage(routes, '/blog/hello')).toMatchObject({ route: { pattern: '/blog/[slug]' }, params: { slug: 'hello' } });
    expect(matchPage(routes, '/')!.route.pattern).toBe('/');
    expect(matchPage(routes, '/blog/')!.route.pattern).toBe('/blog');
  });

  it('matches catch-all routes and decodes segments', () => {
    expect(matchPage(routes, '/docs/a/b%20c')!.params).toEqual({ path: ['a', 'b c'] });
    expect(matchPage(routes, '/docs')).toBeNull();
  });

  it('returns null for unknown paths', () => {
    expect(matchPage(routes, '/nope/deep')).toBeNull();
  });

  it('rejects path traversal and encoded separators', () => {
    for (const evil of ['/../package', '/blog/..', '/%2e%2e/x', '/a%2fb', '/a%5cb', '/x%00', '/%E0%A4%A']) {
      expect(toSegments(evil)).toBeNull();
      expect(matchPage(routes, evil)).toBeNull();
    }
  });

  it('builds concrete paths from params and rejects unsafe values', () => {
    const slug = routes.find(r => r.pattern === '/blog/[slug]')!;
    const docs = routes.find(r => r.pattern === '/docs/[...path]')!;
    expect(buildPath(slug, { slug: 'hi there' })).toBe('/blog/hi%20there');
    expect(buildPath(docs, { path: ['a', 'b'] })).toBe('/docs/a/b');
    expect(() => buildPath(slug, { slug: '..' })).toThrow();
    expect(() => buildPath(slug, {})).toThrow(/Missing param/);
  });

  it('builds forward-slash hydration names on every OS', () => {
    expect(pageComponentName(path.join(dir, 'blog', 'index.js'), dir)).toBe('/pages/blog');
    expect(pageComponentName(path.join(dir, 'blog', '[slug].js'), dir)).toBe('/pages/blog/[slug]');
    expect(pageComponentName(path.join(dir, 'index.js'), dir)).toBe('/pages');
  });
});

describe('hydration data serialization', () => {
  it('round-trips through JSON.parse and cannot close the script tag', () => {
    const data = { s: `"quotes" & 'apos' </script><script>alert(1)</script>`, u: '\u2028' };
    const json = serializeJson(data);
    expect(json).not.toMatch(/<\/script/i);
    expect(JSON.parse(json)).toEqual(data);

    const html = generateDocument('<p>x</p>', { initialData: data });
    const embedded = html.match(/<script id="__APP_DATA__" type="application\/json">([\s\S]*?)<\/script>/)![1];
    expect(JSON.parse(embedded)).toEqual(data);
  });
});
