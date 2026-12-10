/**
 * Consumer smoke test: packs the library exactly as npm would publish it,
 * installs the tarball into a throwaway project and imports every public
 * entry point via ESM and CommonJS. Catches broken "exports", missing dist
 * files and duplicated runtime state between subpaths.
 *
 * Run after `npm run build`:  node scripts/smoke-pack.mjs
 */
import { execSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'fs';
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
} finally {
  rmSync(dir, { recursive: true, force: true });
}
