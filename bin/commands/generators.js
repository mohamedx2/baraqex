/**
 * Code generators: add:page, add:api, add:component.
 *
 * Generated code uses the automatic JSX runtime (no JSX import needed) and
 * only APIs that exist in baraqex. Files are never overwritten unless
 * --force is passed. Works non-interactively: every prompt has a flag.
 */
import path from 'path';
import fs from 'fs';
import chalk from 'chalk';
import { loadConfig, projectPaths } from './app.js';

const SEGMENT = /^([a-zA-Z0-9_-]+|\[[a-zA-Z_][a-zA-Z0-9_]*\]|\[\.\.\.[a-zA-Z_][a-zA-Z0-9_]*\])$/;
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function fail(msg) {
  console.error(chalk.red(`✖ ${msg}`));
  process.exitCode = 1;
}

/** Parse "blog/[slug]" into safe segments, or null. */
export function parseRouteName(name) {
  const segments = String(name ?? '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.(tsx|jsx|ts|js)$/, '')
    .split('/')
    .filter(Boolean);
  if (!segments.length || !segments.every((s) => SEGMENT.test(s))) return null;
  return segments;
}

function useTypeScript(options, cwd) {
  if (options.typescript) return true;
  if (options.javascript || options.jsx) return false;
  return fs.existsSync(path.join(cwd, 'tsconfig.json'));
}

function writeNew(file, content, force) {
  if (fs.existsSync(file) && !force) {
    fail(`${path.relative(process.cwd(), file)} already exists (use --force to overwrite)`);
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  console.log(`${chalk.green('✓')} created ${chalk.bold(path.relative(process.cwd(), file))}`);
  return true;
}

const pascal = (s) =>
  s.replace(/^\[\.\.\.|^\[|\]$/g, '').replace(/(^|[-_\s]+)(\w)/g, (_, __, c) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, '') || 'Page';

const params = (segments) =>
  segments
    .map((s) => s.match(/^\[(\.\.\.)?([a-zA-Z_][a-zA-Z0-9_]*)\]$/))
    .filter(Boolean)
    .map((m) => ({ name: m[2], catchAll: Boolean(m[1]) }));

// ---------------------------------------------------------------------------
// add:page
// ---------------------------------------------------------------------------

export function pageSource({ segments, ts, mode }) {
  const component = segments.length && segments[segments.length - 1] !== 'index' ? pascal(segments[segments.length - 1]) + 'Page' : 'HomePage';
  const ps = params(segments);
  const route = '/' + segments.join('/');
  const paramsType = ps.length ? `{ ${ps.map((p) => `${p.name}: ${p.catchAll ? 'string[]' : 'string'}`).join('; ')} }` : 'Record<string, never>';
  const T = (t) => (ts ? t : '');
  const lines = [];

  if (mode === 'ssr') {
    lines.push(
      `// Runs on every request. Return { props }, { notFound: true } or { redirect: { destination } }.`,
      `export async function getServerSideProps({ params, query }${T(`: { params: ${paramsType}; query: Record<string, string> }`)}) {`,
      `  return { props: { params, renderedAt: new Date().toISOString() } };`,
      `}`,
      ''
    );
  } else if (mode === 'static') {
    if (ps.length) {
      const example = Object.fromEntries(ps.map((p) => [p.name, p.catchAll ? ['example'] : 'example']));
      lines.push(
        `// Which paths \`baraqex export\` generates for this dynamic route.`,
        `export async function getStaticPaths() {`,
        `  return { paths: [{ params: ${JSON.stringify(example)} }] };`,
        `}`,
        ''
      );
    }
    lines.push(
      `// Runs at export time (and per request under \`baraqex start\`).`,
      `export async function getStaticProps({ params }${T(`: { params: ${paramsType} }`)}) {`,
      `  return { props: { params } };`,
      `}`,
      ''
    );
  }

  const propsType = mode === 'plain' ? '' : T(`: { params: ${paramsType}${mode === 'ssr' ? '; renderedAt: string' : ''} }`);
  const propsArg = mode === 'plain' ? '' : `{ params${mode === 'ssr' ? ', renderedAt' : ''} }${propsType}`;
  lines.push(
    `export default function ${component}(${propsArg}) {`,
    `  return (`,
    `    <main>`,
    `      <h1>${route}</h1>`,
    ...(ps.length ? [`      <pre>{JSON.stringify(params)}</pre>`] : []),
    ...(mode === 'ssr' ? [`      <p>Rendered at {renderedAt}</p>`] : []),
    `    </main>`,
    `  );`,
    `}`,
    '',
    `${component}.title = '${route === '/' ? 'Home' : route}';`,
    ''
  );
  return lines.join('\n');
}

export async function addPage(name, options = {}) {
  const segments = parseRouteName(name);
  if (!segments) return fail(`Invalid page name "${name ?? ''}". Use e.g. about, blog/[slug] or docs/[...path]`);
  const mode = options.ssr ? 'ssr' : options.static ? 'static' : 'plain';
  const config = await loadConfig();
  const p = projectPaths(config);
  const ts = useTypeScript(options, process.cwd());
  const file = path.join(p.pages, ...segments) + (ts ? '.tsx' : '.jsx');
  if (writeNew(file, pageSource({ segments, ts, mode }), options.force)) {
    console.log(chalk.dim(`  route: /${segments.join('/')}  (${mode === 'ssr' ? 'rendered per request' : 'static'})`));
  }
}

// ---------------------------------------------------------------------------
// add:api
// ---------------------------------------------------------------------------

export function apiSource({ segments, ts, methods }) {
  const ps = params(segments);
  const T = (t) => (ts ? t : '');
  const req = ts ? 'req: any' : 'req';
  const res = ts ? 'res: any' : 'res';
  const route = '/api/' + segments.map((s) => s.replace(/^\[\.\.\.(.+)\]$/, '*$1').replace(/^\[(.+)\]$/, ':$1')).join('/');
  const paramList = ps.map((p) => `req.params.${p.name}`).join(', ');
  const out = [`// ${route}`, `// Each exported function handles one HTTP method. req/res are Express objects.`, ''];

  for (const m of methods) {
    const fn = m === 'delete' ? 'remove' : m;
    const body =
      m === 'get'
        ? `  res.json({ ok: true${ps.length ? `, params: { ${ps.map((p) => `${p.name}: req.params.${p.name}`).join(', ')} }` : ''} });`
        : m === 'delete'
          ? `  res.status(204).end();`
          : [
              `  const body = req.body ?? {};`,
              `  if (typeof body !== 'object' || Array.isArray(body)) {`,
              `    return res.status(400).json({ error: 'expected a JSON object' });`,
              `  }`,
              `  res.status(${m === 'post' ? 201 : 200}).json({ ok: true, received: body${paramList ? `, params: [${paramList}]` : ''} });`,
            ].join('\n');
    out.push(`${m === 'delete' ? '' : 'export '}${'function'} ${fn}(${req}, ${res})${T(': void')} {`, body, `}`, '');
  }
  if (methods.includes('delete')) out.push(`// \`delete\` is a reserved word, so export the handler under that name`, `export { remove as delete };`, '');
  return out.join('\n');
}

export async function addApi(name, options = {}) {
  const segments = parseRouteName(name);
  if (!segments) return fail(`Invalid route name "${name ?? ''}". Use e.g. users, users/[id]`);
  const methods = String(options.methods ?? 'get,post')
    .split(',')
    .map((m) => m.trim().toLowerCase())
    .filter(Boolean);
  const unknown = methods.filter((m) => !HTTP_METHODS.includes(m));
  if (unknown.length || !methods.length) return fail(`Unknown method(s): ${unknown.join(', ') || '(none)'}. Use ${HTTP_METHODS.join(', ')}`);
  const config = await loadConfig();
  const p = projectPaths(config);
  const ts = useTypeScript(options, process.cwd());
  const file = path.join(p.api, ...segments) + (ts ? '.ts' : '.js');
  if (writeNew(file, apiSource({ segments, ts, methods: [...new Set(methods)] }), options.force)) {
    const route = '/api/' + segments.map((s) => s.replace(/^\[(.+)\]$/, ':$1')).join('/');
    console.log(chalk.dim(`  ${methods.map((m) => m.toUpperCase()).join(', ')} ${route}`));
  }
}

// ---------------------------------------------------------------------------
// add:component
// ---------------------------------------------------------------------------

export function componentSource({ name, ts, state, effect }) {
  const hooks = [state && 'useState', effect && 'useEffect'].filter(Boolean);
  const lines = [];
  if (hooks.length) lines.push(`import { ${hooks.join(', ')} } from 'baraqex';`);
  if (lines.length) lines.push('');
  if (ts) lines.push(`export interface ${name}Props {`, `  title?: string;`, `  children?: any;`, `}`, '');
  lines.push(`export default function ${name}({ title, children }${ts ? `: ${name}Props` : ''}) {`);
  if (state) lines.push(`  const [count, setCount] = useState(0);`);
  if (effect) lines.push(`  useEffect(() => {`, `    // runs after the component mounts in the browser`, `    return () => {`, `      // cleanup when it unmounts`, `    };`, `  }, []);`);
  lines.push(
    `  return (`,
    `    <section className="${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}">`,
    `      {title ? <h2>{title}</h2> : null}`,
    ...(state ? [`      <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>`] : []),
    `      {children}`,
    `    </section>`,
    `  );`,
    `}`,
    ''
  );
  return lines.join('\n');
}

export async function addComponent(name, options = {}) {
  if (!name || !/^[A-Z][A-Za-z0-9]*$/.test(name)) {
    return fail(`Invalid component name "${name ?? ''}". Use PascalCase, e.g. NavBar`);
  }
  const config = await loadConfig();
  const p = projectPaths(config);
  const ts = useTypeScript(options, process.cwd());
  const dir = options.path ? path.resolve(options.path) : path.join(p.src, 'components');
  const file = path.join(dir, `${name}${ts ? '.tsx' : '.jsx'}`);
  const created = writeNew(file, componentSource({ name, ts, state: options.state !== false, effect: Boolean(options.effect) }), options.force);
  if (created) console.log(chalk.dim(`  import ${name} from '${path.relative(p.pages, file).split(path.sep).join('/').replace(/\.(t|j)sx$/, '')}';  // from a page in ${path.relative(process.cwd(), p.pages)}`));
}

// ---------------------------------------------------------------------------

export function registerGeneratorCommands(program) {
  program
    .command('add:page <name>')
    .description('Create a page, e.g. about, blog/[slug], docs/[...path]')
    .option('--ssr', 'Render on every request (getServerSideProps)')
    .option('--static', 'Static data (getStaticProps, plus getStaticPaths for dynamic routes)')
    .option('--typescript', 'Write .tsx (default when tsconfig.json exists)')
    .option('--javascript', 'Write .jsx')
    .option('-f, --force', 'Overwrite an existing file')
    .action((name, o) => addPage(name, o));

  program
    .command('add:api <name>')
    .description('Create an API route, e.g. users or users/[id]')
    .option('-m, --methods <list>', `Comma-separated methods (${HTTP_METHODS.join(',')})`, 'get,post')
    .option('--typescript', 'Write .ts (default when tsconfig.json exists)')
    .option('--javascript', 'Write .js')
    .option('-f, --force', 'Overwrite an existing file')
    .action((name, o) => addApi(name, o));

  program
    .command('add:component <name>')
    .description('Create a component in src/components')
    .option('-p, --path <dir>', 'Directory (default: src/components)')
    .option('--no-state', 'Without the useState example')
    .option('--effect', 'Include a useEffect example')
    .option('--typescript', 'Write .tsx (default when tsconfig.json exists)')
    .option('--jsx', 'Write .jsx')
    .option('-f, --force', 'Overwrite an existing file')
    .action((name, o) => addComponent(name, o));
}
