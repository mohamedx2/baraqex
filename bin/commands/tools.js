/**
 * Project tools: doctor, routes, analyze, bench, info.
 *
 * Every number and check here is computed from the current project or
 * measured on this machine. Nothing is hardcoded.
 */
import path from 'path';
import fs from 'fs';
import os from 'os';
import zlib from 'zlib';
import net from 'net';
import { execSync } from 'child_process';
import { performance } from 'perf_hooks';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import { loadConfig, projectPaths } from './app.js';

const CLI_PKG = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
const PAGE_EXT = /\.(tsx|jsx|ts|js|mjs)$/;

const ok = (msg) => console.log(`  ${chalk.green('✓')} ${msg}`);
const warn = (msg) => console.log(`  ${chalk.yellow('⚠')} ${msg}`);
const bad = (msg) => console.log(`  ${chalk.red('✖')} ${msg}`);
const heading = (msg) => console.log(`\n${chalk.bold.cyan(msg)}`);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function walk(dir, filter = () => true) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith('.')) return [];
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, filter) : filter(full) ? [full] : [];
  });
}

const isSource = (f) => PAGE_EXT.test(f) && !f.endsWith('.d.ts') && !/\.(test|spec)\./.test(f);

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

function installedBaraqexVersion(cwd = process.cwd()) {
  return readJson(path.join(cwd, 'node_modules', 'baraqex', 'package.json'))?.version ?? null;
}

function major(v) {
  return Number(String(v).replace(/^[^\d]*/, '').split('.')[0]);
}

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer().once('error', () => resolve(false)).once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '0.0.0.0');
  });
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

function routeFromFile(root, file, kind) {
  const rel = path.relative(root, file).split(path.sep).join('/').replace(PAGE_EXT, '');
  const segs = rel.split('/');
  if (segs[segs.length - 1] === 'index') segs.pop();
  const pattern = '/' + segs.join('/');
  if (kind === 'api') {
    return ('/api' + pattern.replace(/\[\.\.\.([^\]]+)\]/g, '*$1').replace(/\[([^\]]+)\]/g, ':$1')).replace(/\/$/, '') || '/api';
  }
  return pattern;
}

function detectExports(file) {
  const src = fs.readFileSync(file, 'utf8');
  const has = (name) =>
    new RegExp(`export\\s+(async\\s+)?function\\s+${name}\\b|export\\s+(const|let|var)\\s+${name}\\b|as\\s+${name}\\s*[},]`).test(src);
  return { src, has };
}

export function collectRoutes(cwd = process.cwd(), config) {
  const p = projectPaths(config, cwd);
  const pages = walk(p.pages, isSource)
    .filter((f) => !path.basename(f).startsWith('_'))
    .map((file) => {
      const { src, has } = detectExports(file);
      const mode = has('getServerSideProps')
        ? 'ssr'
        : has('getStaticProps') || has('getStaticPaths')
          ? 'static'
          : 'static';
      return {
        route: routeFromFile(p.pages, file, 'page'),
        file: path.relative(cwd, file),
        mode,
        dynamic: file.includes('['),
        defaultExport: /export\s+default\b/.test(src),
        hasStaticPaths: has('getStaticPaths'),
      };
    })
    .sort((a, b) => a.route.localeCompare(b.route));

  const methods = ['get', 'post', 'put', 'patch', 'delete', 'options'];
  const api = walk(p.api, isSource)
    .filter((f) => !path.basename(f).startsWith('_'))
    .map((file) => {
      const { has } = detectExports(file);
      return { route: routeFromFile(p.api, file, 'api'), file: path.relative(cwd, file), methods: methods.filter(has) };
    })
    .sort((a, b) => a.route.localeCompare(b.route));

  return { pages, api };
}

export async function routes(options = {}) {
  const config = await loadConfig();
  const { pages, api } = collectRoutes(process.cwd(), config);
  if (options.json) {
    console.log(JSON.stringify({ pages, api }, null, 2));
    return;
  }
  heading(`Pages (${pages.length})`);
  if (!pages.length) console.log(chalk.dim('  none. Create one with `baraqex add:page <name>`'));
  for (const r of pages) {
    const mode = r.mode === 'ssr' ? chalk.magenta('SSR   ') : chalk.green('static');
    const note = r.dynamic && r.mode === 'static' && !r.hasStaticPaths ? chalk.yellow('  (no getStaticPaths: skipped by export)') : '';
    console.log(`  ${mode}  ${chalk.bold(r.route.padEnd(28))} ${chalk.dim(r.file)}${note}`);
  }
  heading(`API routes (${api.length})`);
  if (!api.length) console.log(chalk.dim('  none. Create one with `baraqex add:api <name>`'));
  for (const r of api) {
    const m = r.methods.length ? r.methods.map((x) => x.toUpperCase()).join(',') : chalk.red('no handlers');
    console.log(`  ${chalk.cyan(m.padEnd(22))} ${chalk.bold(r.route.padEnd(28))} ${chalk.dim(r.file)}`);
  }
  console.log(chalk.dim(`\n  SSR = rendered per request (getServerSideProps). static = included in \`baraqex export\`.`));
}

// ---------------------------------------------------------------------------
// analyze (real bundle sizes from the last build)
// ---------------------------------------------------------------------------

export async function analyze(options = {}) {
  const config = await loadConfig();
  const p = projectPaths(config);
  const bundleDir = path.join(p.clientOut, '_baraqex');
  if (!fs.existsSync(bundleDir)) {
    console.error(chalk.red('No build found. Run `baraqex build` first.'));
    process.exitCode = 1;
    return;
  }
  const manifest = readJson(path.join(p.out, 'manifest.json'));
  const files = walk(bundleDir, (f) => f.endsWith('.js'))
    .map((file) => {
      const buf = fs.readFileSync(file);
      return { file: path.relative(bundleDir, file).split(path.sep).join('/'), raw: buf.length, gzip: zlib.gzipSync(buf, { level: 9 }).length };
    })
    .sort((a, b) => b.gzip - a.gzip);
  const assets = walk(p.clientOut, (f) => !f.includes(`${path.sep}_baraqex${path.sep}`)).map((f) => fs.statSync(f).size);
  const serverModules = walk(p.serverOut, (f) => f.endsWith('.js'));
  const total = files.reduce((s, f) => ({ raw: s.raw + f.raw, gzip: s.gzip + f.gzip }), { raw: 0, gzip: 0 });
  const entry = files.find((f) => f.file === 'client.js');

  if (options.json) {
    console.log(JSON.stringify({ builtAt: manifest?.builtAt, client: files, total, publicAssets: assets.length, serverModules: serverModules.length }, null, 2));
    return;
  }
  heading('Client bundle (measured from .baraqex/client/_baraqex)');
  console.log(chalk.dim(`  ${'file'.padEnd(36)} ${'size'.padStart(10)} ${'gzip'.padStart(10)}`));
  for (const f of files) {
    console.log(`  ${f.file.padEnd(36)} ${formatBytes(f.raw).padStart(10)} ${formatBytes(f.gzip).padStart(10)}`);
  }
  console.log(`  ${chalk.bold('total'.padEnd(36))} ${chalk.bold(formatBytes(total.raw).padStart(10))} ${chalk.bold(formatBytes(total.gzip).padStart(10))}`);
  heading('Summary');
  if (entry) console.log(`  Entry (loaded on every page): ${formatBytes(entry.gzip)} gzip`);
  console.log(`  Page/shared chunks loaded on demand: ${files.length - (entry ? 1 : 0)}`);
  console.log(`  Public assets: ${assets.length} files, ${formatBytes(assets.reduce((a, b) => a + b, 0))}`);
  console.log(`  Server modules: ${serverModules.length}`);
  if (manifest?.builtAt) console.log(chalk.dim(`  Built at ${manifest.builtAt}`));
}

// ---------------------------------------------------------------------------
// bench (real measurements on this machine)
// ---------------------------------------------------------------------------

export async function bench(options = {}) {
  const { renderToString, renderToStream, jsx } = await import('baraqex');
  const count = Number(options.components ?? 1000);
  const iterations = Number(options.iterations ?? 50);

  const Row = ({ i }) => jsx('li', { className: i % 2 ? 'odd' : 'even', 'data-i': i, children: [jsx('span', { children: `Item ${i}` }), jsx('b', { children: i * 2 })] });
  const App = () => jsx('main', { children: [jsx('h1', { children: 'Benchmark' }), jsx('ul', { children: Array.from({ length: count }, (_, i) => jsx(Row, { i })) })] });
  const tree = jsx(App, {});

  const time = (fn) => {
    const samples = [];
    for (let i = 0; i < iterations; i++) {
      const t = performance.now();
      fn();
      samples.push(performance.now() - t);
    }
    samples.sort((a, b) => a - b);
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    return { mean, p50: samples[Math.floor(samples.length * 0.5)], p95: samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] };
  };

  for (let i = 0; i < 5; i++) renderToString(tree); // warm up
  const html = renderToString(tree);
  global.gc?.();
  const heapBefore = process.memoryUsage().heapUsed;
  const ssr = time(() => renderToString(tree));
  const heapAfter = process.memoryUsage().heapUsed;

  // Time to first chunk with streaming
  const ttfb = [];
  for (let i = 0; i < Math.min(iterations, 20); i++) {
    const t = performance.now();
    const it = renderToStream(tree, { chunkSize: 4096 });
    await it.next();
    ttfb.push(performance.now() - t);
    await it.return?.();
  }
  ttfb.sort((a, b) => a - b);

  const result = {
    machine: `${os.cpus()[0]?.model?.trim() ?? 'unknown CPU'}, Node ${process.version}`,
    components: count + 2,
    iterations,
    htmlBytes: Buffer.byteLength(html),
    renderToString: ssr,
    streamFirstChunkMs: ttfb[Math.floor(ttfb.length / 2)],
    heapDeltaMB: (heapAfter - heapBefore) / 1024 / 1024,
  };

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  const ms = (n) => `${n.toFixed(2)} ms`;
  heading('SSR benchmark (measured now, on this machine)');
  console.log(chalk.dim(`  ${result.machine}`));
  console.log(`  Tree: ${result.components} components → ${formatBytes(result.htmlBytes)} of HTML, ${iterations} runs`);
  console.log(`  renderToString   mean ${ms(ssr.mean)}   p50 ${ms(ssr.p50)}   p95 ${ms(ssr.p95)}`);
  console.log(`  renderToStream   first chunk after ${ms(result.streamFirstChunkMs)} (median)`);
  console.log(`  Throughput       ${Math.round((result.components / ssr.mean) * 1000).toLocaleString()} components/s`);
  console.log(chalk.dim('\n  Change the size with --components <n> and --iterations <n>. Use --json for machine-readable output.'));
  return result;
}

// ---------------------------------------------------------------------------
// info
// ---------------------------------------------------------------------------

function tryExec(cmd) {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).toString().trim();
  } catch {
    return null;
  }
}

export async function info(options = {}) {
  const pkg = readJson(path.join(process.cwd(), 'package.json'));
  const data = {
    cli: CLI_PKG.version,
    project: pkg ? { name: pkg.name, version: pkg.version, baraqex: pkg.dependencies?.baraqex ?? pkg.devDependencies?.baraqex ?? null, installed: installedBaraqexVersion() } : null,
    node: process.version,
    npm: tryExec('npm --version'),
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    cpus: os.cpus().length,
    memory: formatBytes(os.totalmem()),
    go: tryExec('go version'),
    docker: tryExec('docker --version'),
  };
  if (options.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  heading('Environment');
  console.log(`  baraqex CLI  ${data.cli}`);
  console.log(`  Node         ${data.node}   npm ${data.npm ?? chalk.dim('not found')}`);
  console.log(`  OS           ${data.os}, ${data.cpus} CPUs, ${data.memory}`);
  console.log(`  Go           ${data.go ?? chalk.dim('not installed (only needed for add:wasm)')}`);
  console.log(`  Docker       ${data.docker ?? chalk.dim('not installed (only needed for docker builds)')}`);
  heading('Project');
  if (!data.project) console.log(chalk.dim('  no package.json in this folder'));
  else {
    console.log(`  ${data.project.name ?? '(unnamed)'} ${data.project.version ?? ''}`);
    console.log(`  baraqex      wanted ${data.project.baraqex ?? chalk.yellow('not a dependency')}, installed ${data.project.installed ?? chalk.yellow('not installed')}`);
  }
}

// ---------------------------------------------------------------------------
// doctor
// ---------------------------------------------------------------------------

export async function doctor() {
  const cwd = process.cwd();
  let errors = 0;
  let warnings = 0;
  const E = (m) => { errors++; bad(m); };
  const W = (m) => { warnings++; warn(m); };

  heading('Environment');
  const nodeMajor = major(process.version);
  nodeMajor >= 18 ? ok(`Node ${process.version}`) : E(`Node ${process.version}: baraqex needs Node 18 or newer`);

  heading('Project');
  const pkg = readJson(path.join(cwd, 'package.json'));
  if (!pkg) {
    E('No package.json here. Run this inside a project, or create one with `baraqex create my-app`');
    return finish();
  }
  ok(`package.json (${pkg.name ?? 'unnamed'})`);
  if (pkg.type !== 'module') W('package.json has no "type": "module" (API routes and config are loaded as ES modules)');
  const wanted = pkg.dependencies?.baraqex ?? pkg.devDependencies?.baraqex;
  const installed = installedBaraqexVersion(cwd);
  if (!wanted) E('baraqex is not in dependencies. Run `npm install baraqex`');
  else if (!installed) E(`baraqex ${wanted} is listed but not installed. Run \`npm install\``);
  else ok(`baraqex ${installed} installed (wanted ${wanted})`);
  if (installed && major(installed) !== major(CLI_PKG.version)) W(`CLI is ${CLI_PKG.version} but the project uses ${installed}. Prefer \`npx baraqex\``);

  let config;
  try {
    config = await loadConfig(cwd);
    const file = ['baraqex.config.js', 'baraqex.config.mjs'].find((f) => fs.existsSync(path.join(cwd, f)));
    ok(file ? `${file} loaded` : 'No baraqex.config.js (using defaults)');
  } catch (e) {
    E(`baraqex.config.js failed to load: ${e.message}`);
    return finish();
  }
  const port = Number(config.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) E(`config.port must be 1-65535 (got ${config.port})`);

  const tsconfig = readJson(path.join(cwd, 'tsconfig.json'));
  if (tsconfig) {
    const co = tsconfig.compilerOptions ?? {};
    co.jsx === 'react-jsx' && co.jsxImportSource === 'baraqex'
      ? ok('tsconfig.json uses the baraqex JSX runtime')
      : W('tsconfig.json should set "jsx": "react-jsx" and "jsxImportSource": "baraqex" (editor types)');
  }

  heading('Routes');
  const { pages, api } = collectRoutes(cwd, config);
  const p = projectPaths(config, cwd);
  if (!pages.length && !api.length) E(`No pages in ${path.relative(cwd, p.pages)} and no API routes in ${path.relative(cwd, p.api)}`);
  else ok(`${pages.length} pages, ${api.length} API routes`);
  for (const r of pages) {
    if (!r.defaultExport) E(`${r.file} has no default export (pages must export a component)`);
    if (r.dynamic && r.mode === 'static' && !r.hasStaticPaths) W(`${r.file} is dynamic without getStaticPaths: it will be skipped by \`baraqex export\``);
  }
  for (const r of api) if (!r.methods.length) E(`${r.file} exports no handlers (get/post/put/patch/delete/options)`);
  if (!pages.some((r) => r.route === '/404')) W('No 404 page. Add one with `baraqex add:page 404`');

  heading('Build & deploy');
  const manifest = readJson(path.join(p.out, 'manifest.json'));
  if (!manifest) W('Not built yet. `baraqex build` is needed before `baraqex start`');
  else {
    const newest = Math.max(0, ...walk(p.src, () => true).map((f) => fs.statSync(f).mtimeMs));
    newest > Date.parse(manifest.builtAt) ? W(`Build is older than your sources (built ${manifest.builtAt}). Run \`baraqex build\``) : ok(`Build is up to date (${manifest.builtAt})`);
  }
  fs.existsSync(path.join(cwd, 'Dockerfile')) ? ok('Dockerfile present') : W('No Dockerfile. Generate one with `baraqex docker`');
  (await portFree(port)) ? ok(`Port ${port} is free`) : W(`Port ${port} is in use (set PORT or --port)`);

  return finish();

  function finish() {
    console.log(
      `\n${errors ? chalk.red(`${errors} problem(s)`) : chalk.green('No problems')}${warnings ? chalk.yellow(`, ${warnings} warning(s)`) : ''}`
    );
    if (errors) process.exitCode = 1;
    return { errors, warnings };
  }
}

// ---------------------------------------------------------------------------

export function registerToolCommands(program) {
  program.command('doctor').description('Check the project setup and report real problems').action(() => doctor());
  program.command('routes').description('List pages and API routes found in the project').option('--json', 'JSON output').action((o) => routes(o));
  program.command('analyze').description('Show real client bundle sizes (raw and gzip) from the last build').option('--json', 'JSON output').action((o) => analyze(o));
  program
    .command('bench')
    .description('Measure SSR rendering speed on this machine')
    .option('-c, --components <n>', 'Components in the benchmark tree', '1000')
    .option('-i, --iterations <n>', 'Timed runs', '50')
    .option('--json', 'JSON output')
    .action((o) => bench(o));
  program.command('info').description('Show environment and project versions').option('--json', 'JSON output').action((o) => info(o));
}
