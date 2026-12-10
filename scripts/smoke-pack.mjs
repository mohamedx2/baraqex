/**
 * Consumer smoke test: packs the library exactly as npm would publish it,
 * installs the tarball into a throwaway project and imports every public
 * entry point via ESM and CommonJS. Catches broken "exports", missing dist
 * files and duplicated runtime state between subpaths.
 *
 * Run after `npm run build`:  node scripts/smoke-pack.mjs
 */
import { execSync } from 'child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'baraqex-smoke-'));
const run = (cmd, cwd = dir) => {
  try {
    return execSync(cmd, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString();
  } catch (error) {
    // show what the failing command printed (stdout is captured, not inherited)
    if (error.stdout) process.stderr.write(error.stdout.toString());
    throw error;
  }
};

try {
  run(`npm pack --ignore-scripts --pack-destination "${dir}"`, root);
  const tarball = readdirSync(dir).find(f => f.endsWith('.tgz'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'smoke', private: true, type: 'module' }));
  run(`npm install ./${tarball} --no-audit --no-fund --ignore-scripts`);

  const subpaths = Object.keys(pkg.exports)
    .filter(k => k !== './package.json')
    .map(k => (k === '.' ? pkg.name : `${pkg.name}/${k.slice(2)}`));

  writeFileSync(join(dir, 'check.mjs'), `
    import { createRequire } from 'module';
    import assert from 'assert/strict';
    for (const s of ${JSON.stringify(subpaths)}) {
      const m = await import(s);
      assert.ok(Object.keys(m).length > 0, s + ' has no exports');
    }
    const { renderToString } = await import('${pkg.name}');
    const { useState } = await import('${pkg.name}/hooks');
    const { jsx } = await import('${pkg.name}/jsx-runtime');
    function App() { const [n] = useState(41); return jsx('ul', { children: jsx('li', { children: n + 1 }, 'k') }); }
    assert.equal(renderToString(jsx(App, {})), '<ul><li>42</li></ul>');
    const cjs = createRequire(import.meta.url)('${pkg.name}');
    assert.equal(typeof cjs.renderToString, 'function');
    console.log('smoke: ' + ${subpaths.length} + ' entry points OK (ESM + CJS)');
  `);
  process.stdout.write(run('node check.mjs'));

  // --- SSR + SSG end to end against the installed package -----------------
  const page = (rel, src) => {
    const file = join(dir, 'pages', rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, src);
  };
  page('index.js', `
    import { jsx } from 'baraqex/jsx-runtime';
    import { useState } from 'baraqex/hooks';
    export default function Home({ greeting }) {
      const [n] = useState(2);
      return jsx('main', { children: [jsx('h1', { children: greeting }), jsx('p', { children: 'n=' + n })] });
    }
    Home.title = 'Home';
    export async function getStaticProps() { return { props: { greeting: 'Hello "SSR" </script>' } }; }
  `);
  page('blog/[slug].js', `
    import { jsx } from 'baraqex/jsx-runtime';
    export default async function Post({ params, query }) {
      await new Promise(r => setTimeout(r, 1));
      return jsx('article', { children: 'post:' + params.slug + (query.x ? ':' + query.x : '') });
    }
    export async function getStaticPaths() { return { paths: [{ params: { slug: 'a' } }, { params: { slug: 'b' } }] }; }
    export async function getServerSideProps({ params }) {
      if (params.slug === 'missing') return { notFound: true };
      if (params.slug === 'old') return { redirect: { destination: '/blog/a', permanent: true } };
      return { props: {} };
    }
  `);
  page('404.js', `
    import { jsx } from 'baraqex/jsx-runtime';
    export default () => jsx('h1', { children: 'Custom 404' });
  `);
  mkdirSync(join(dir, 'public'), { recursive: true });
  writeFileSync(join(dir, 'public', 'robots.txt'), 'User-agent: *');
  mkdirSync(join(dir, 'api'), { recursive: true });

  copyFileSync(join(root, 'scripts', 'smoke-pages.mjs'), join(dir, 'pages-check.mjs'));
  process.stdout.write(run('node pages-check.mjs'));

  // CLI: scaffold the default template from the packed package and drive every project command
  const cli = `node "${join(dir, 'node_modules', 'baraqex', 'bin', 'baraqex.js')}"`;
  run(`${cli} create app -y`);
  const app = join(dir, 'app');
  run(`npm install ../${tarball} --no-audit --no-fund --ignore-scripts`, app);
  run(`${cli} add:page contact --ssr`, app);
  run(`${cli} add:page "docs/[...path]" --static`, app);
  run(`${cli} add:api "users/[id]" -m get,put,delete`, app);
  run(`${cli} add:component NavBar --effect`, app);
  const routes = JSON.parse(run(`${cli} routes --json`, app));
  const need = ['/', '/about', '/contact', '/docs/[...path]'];
  for (const r of need) if (!routes.pages.some(p => p.route === r)) throw new Error(`routes: missing ${r}`);
  const users = routes.api.find(a => a.route === '/api/users/:id');
  if (!users || users.methods.join() !== 'get,put,delete') throw new Error('routes: /api/users/:id methods wrong ' + JSON.stringify(users));
  run(`${cli} build`, app);
  run(`${cli} doctor`, app); // exits 1 on problems
  const sizes = JSON.parse(run(`${cli} analyze --json`, app));
  if (!sizes.client.some(f => f.file === 'client.js') || !(sizes.total.gzip > 0)) throw new Error('analyze: no client bundle');
  const b = JSON.parse(run(`${cli} bench --json -c 50 -i 3`, app));
  if (!(b.renderToString.mean > 0) || !(b.htmlBytes > 0)) throw new Error('bench: no measurement');
  run(`${cli} export`, app);
  for (const f of ['about/index.html', 'docs/example/index.html', '404.html']) readFileSync(join(app, 'out', f));
  run('node --test test/app.test.mjs', app);
  console.log('✓ CLI: create, add:page/api/component, routes, build, doctor, analyze, bench, export and the app tests OK');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
