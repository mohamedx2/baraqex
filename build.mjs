/**
 * Baraqex build.
 *
 * - Client/universal entries are built in ONE esbuild pass with code splitting,
 *   so `baraqex`, `baraqex/hooks`, `baraqex/router`, ... share a single copy of
 *   the core runtime (hook state, current root, context). Building them
 *   separately would give each subpath its own hook state and break apps that
 *   mix imports.
 * - Server entries are part of that same pass (dist/server/*), so SSR and
 *   user pages share hook/context state.
 * - A CommonJS bundle of the main entry backs the `require` export condition.
 * - Every path referenced from package.json "exports" is verified at the end,
 *   so a missing file fails the build instead of failing for users.
 */
import { build } from 'esbuild';
import { execSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';

const common = {
  bundle: true,
  sourcemap: true,
  minify: false,
  target: 'es2020',
  // Dependencies and Node built-ins are resolved by the consumer, never inlined.
  packages: 'external',
  define: { global: 'globalThis' },
  logLevel: 'warning',
};

const clientEntries = {
  index: 'src/index.ts',
  browser: 'src/browser.ts',
  wasm: 'src/wasm.ts',
  'jsx-runtime': 'src/jsx-runtime.ts',
  'jsx-dev-runtime': 'src/jsx-dev-runtime.ts',
  hooks: 'src/hooks.ts',
  router: 'src/router.ts',
  store: 'src/store.ts',
  forms: 'src/forms.ts',
};

// Server entries live in the SAME split build as the client entries so the
// server renderer and user pages (which import 'baraqex') share one runtime.
const serverEntries = {
  'server/index': 'src/server/index.ts',
  'server/database': 'src/server/database.ts',
  'server/auth': 'src/server/auth.ts',
  'server/middleware': 'src/server/middleware.ts',
  'server/api-router': 'src/server/api-router.ts',
  'server/wasm': 'src/server/wasm.ts',
};

function step(label, fn) {
  return async () => {
    process.stdout.write(`• ${label}... `);
    const start = Date.now();
    await fn();
    console.log(`done (${Date.now() - start} ms)`);
  };
}

const steps = [
  step('Type declarations', () => {
    execSync('npx tsc --emitDeclarationOnly', { stdio: 'inherit' });
  }),
  step('ESM bundles (client, universal and server; shared chunks)', () =>
    build({
      ...common,
      entryPoints: { ...clientEntries, ...serverEntries },
      outdir: 'dist',
      format: 'esm',
      platform: 'neutral',
      splitting: true,
      chunkNames: 'chunks/[name]-[hash]',
    })
  ),
  step('CommonJS bundle', () =>
    build({
      ...common,
      entryPoints: ['src/index.ts'],
      outfile: 'dist/index.cjs',
      format: 'cjs',
      platform: 'node',
    })
  ),
  step('Package metadata', () => {
    mkdirSync('dist/server', { recursive: true });
    writeFileSync('dist/server/package.json', JSON.stringify({ type: 'module', sideEffects: false }, null, 2));
  }),
  step('Verify package.json exports', verifyExports),
];

function collectTargets(node, out = []) {
  if (typeof node === 'string') out.push(node);
  else if (node && typeof node === 'object') Object.values(node).forEach(v => collectTargets(v, out));
  return out;
}

function verifyExports() {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const missing = collectTargets(pkg.exports)
    .filter(p => p.startsWith('./dist/'))
    .filter(p => !existsSync(p));
  if (missing.length) {
    throw new Error(`package.json exports point to missing files:\n  ${missing.join('\n  ')}`);
  }
}

try {
  console.log('Building baraqex\n');
  for (const run of steps) await run();
  console.log('\nBuild complete.');
} catch (error) {
  console.error('\nBuild failed:', error.message ?? error);
  process.exit(1);
}
