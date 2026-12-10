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
const run = (cmd, cwd = dir) => execSync(cmd, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString();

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
} finally {
  rmSync(dir, { recursive: true, force: true });
}
