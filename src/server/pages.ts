/**
 * File-based pages: route resolution, data loading and rendering.
 *
 * Shared by the SSR server (`Server`) and the static site generator
 * (`generateStaticSite`) so both produce identical HTML.
 *
 * Page module contract (all exports except `default` are optional):
 *
 *   export default function Page(props) { ... }          // may be async
 *   export async function getServerSideProps(ctx) {      // SSR, every request
 *     return { props } | { notFound: true } | { redirect: { destination, permanent? } };
 *   }
 *   export async function getStaticProps(ctx) { ... }     // SSG (also used by SSR)
 *   export async function getStaticPaths() {              // SSG for [param] pages
 *     return { paths: [{ params: { id: '1' } }] };
 *   }
 *   Page.title / Page.getTitle(props), Page.description / Page.getDescription(props),
 *   Page.meta / Page.getMeta(props)
 *
 * Routes: `index` → `/`, `about` → `/about`, `blog/[slug]` → `/blog/:slug`,
 * `docs/[...path]` → catch-all. Files and folders starting with `_` are not
 * routes. `404` is used as the not-found page.
 */

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { renderToString } from '../core/server-renderer.js';
import { jsx } from '../core/jsx-runtime.js';
import { generateDocument, type DocumentOptions } from './templates.js';

export const PAGE_EXTENSIONS = ['.js', '.mjs', '.jsx', '.ts', '.tsx'];

export interface PageRoute {
  /** Absolute file path */
  file: string;
  /** Route segments, e.g. ['blog', '[slug]'] */
  segments: string[];
  /** Pattern for display, e.g. /blog/[slug] */
  pattern: string;
  dynamic: boolean;
}

export interface PageMatch {
  route: PageRoute;
  params: Record<string, string | string[]>;
}

export interface PageContext {
  path: string;
  params: Record<string, string | string[]>;
  query: Record<string, any>;
  req?: any;
  res?: any;
}

export type PageResult =
  | { kind: 'html'; html: string; statusCode: number; props: Record<string, any> }
  | { kind: 'redirect'; destination: string; statusCode: number }
  | { kind: 'notFound' };

export interface RenderPageOptions {
  /** 'ssr' runs getServerSideProps (falling back to getStaticProps); 'ssg' only getStaticProps */
  mode: 'ssr' | 'ssg';
  pagesDir: string;
  /** Re-import page modules on every call (dev hot reload). Never use in production: leaks memory. */
  fresh?: boolean;
  /** Extra document options (scripts, styles, lang, ...) */
  document?: DocumentOptions;
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

/** List every routable page under pagesDir, static routes before dynamic ones. */
export function listPages(pagesDir: string): PageRoute[] {
  const root = path.resolve(pagesDir);
  const routes: PageRoute[] = [];
  if (!fs.existsSync(root)) return routes;

  const walk = (dir: string, prefix: string[]) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, [...prefix, entry.name]);
        continue;
      }
      const ext = path.extname(entry.name);
      if (!PAGE_EXTENSIONS.includes(ext) || entry.name.endsWith('.d.ts')) continue;
      if (/\.(test|spec)\.[a-z]+$/.test(entry.name)) continue;
      const base = entry.name.slice(0, -ext.length);
      const segments = base === 'index' ? prefix : [...prefix, base];
      routes.push({
        file: full,
        segments,
        pattern: '/' + segments.join('/'),
        dynamic: segments.some(s => s.startsWith('[')),
      });
    }
  };
  walk(root, []);

  return routes.sort((a, b) => routeRank(a) - routeRank(b));
}

function routeRank(r: PageRoute): number {
  // static < [param] < [...catchAll]; deeper static paths first
  if (r.segments.some(s => s.startsWith('[...'))) return 2000 - r.segments.length;
  if (r.dynamic) return 1000 - r.segments.length;
  return -r.segments.length;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/**
 * Split a URL path into safe segments. Returns null for anything that could
 * escape the pages directory (.., encoded slashes, null bytes, backslashes).
 */
export function toSegments(urlPath: string): string[] | null {
  const pathname = urlPath.split('?')[0].split('#')[0];
  const segments: string[] = [];
  for (const raw of pathname.split('/')) {
    if (raw === '') continue;
    let seg: string;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (seg === '.' || seg === '..' || /[\\/\0]/.test(seg)) return null;
    segments.push(seg);
  }
  return segments;
}

export function matchPage(routes: PageRoute[], urlPath: string): PageMatch | null {
  const segments = toSegments(urlPath);
  if (!segments) return null;

  for (const route of routes) {
    const params = matchSegments(route.segments, segments);
    if (params) return { route, params };
  }
  return null;
}

function matchSegments(pattern: string[], actual: string[]): Record<string, string | string[]> | null {
  const params: Record<string, string | string[]> = {};
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i];
    const catchAll = p.match(/^\[\.\.\.(.+)\]$/);
    if (catchAll) {
      const rest = actual.slice(i);
      if (rest.length === 0) return null;
      params[catchAll[1]] = rest;
      return params;
    }
    if (i >= actual.length) return null;
    const param = p.match(/^\[(.+)\]$/);
    if (param) params[param[1]] = actual[i];
    else if (p !== actual[i]) return null;
  }
  return pattern.length === actual.length ? params : null;
}

/** Build a concrete URL path for a route from params (used by SSG). */
export function buildPath(route: PageRoute, params: Record<string, string | string[]>): string {
  const parts = route.segments.flatMap(seg => {
    const catchAll = seg.match(/^\[\.\.\.(.+)\]$/);
    if (catchAll) {
      const v = params[catchAll[1]];
      if (v == null) throw new Error(`Missing param "${catchAll[1]}" for ${route.pattern}`);
      return (Array.isArray(v) ? v : String(v).split('/')).map(String);
    }
    const param = seg.match(/^\[(.+)\]$/);
    if (param) {
      const v = params[param[1]];
      if (v == null) throw new Error(`Missing param "${param[1]}" for ${route.pattern}`);
      return [String(v)];
    }
    return [seg];
  });
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..' || /[\\/\0]/.test(p)) {
      throw new Error(`Invalid path segment "${p}" for ${route.pattern}`);
    }
  }
  return '/' + parts.map(encodeURIComponent).join('/');
}

// ---------------------------------------------------------------------------
// Loading and rendering
// ---------------------------------------------------------------------------

export async function loadPageModule(file: string, fresh = false): Promise<any> {
  const url = pathToFileURL(path.resolve(file)).href;
  const mod = await import(fresh ? `${url}?t=${Date.now()}` : url);
  if (!mod || typeof mod.default !== 'function') {
    throw new Error(`Page ${file} must default-export a component function`);
  }
  return mod;
}

/** Hydration id for a page file, always with forward slashes: /pages/blog/[slug] */
export function pageComponentName(file: string, pagesDir: string): string {
  const rel = path.relative(path.resolve(pagesDir), file).split(path.sep).join('/');
  const noExt = rel.replace(/\.[^/.]+$/, '');
  const clean = noExt === 'index' ? '' : noExt.replace(/\/index$/, '');
  return `/pages/${clean}`.replace(/\/$/, '') || '/pages';
}

/** Render a component tree to HTML, awaiting an async component at the top level. */
export async function renderComponentToHtml(Component: any, props: Record<string, any>): Promise<string> {
  const isAsync = Component.constructor?.name === 'AsyncFunction';
  if (isAsync) {
    const tree = await Component(props);
    return renderToString(tree);
  }
  return renderToString(jsx(Component, props));
}

export async function renderPage(match: PageMatch, ctx: PageContext, options: RenderPageOptions): Promise<PageResult> {
  const mod = await loadPageModule(match.route.file, options.fresh);
  const Page = mod.default;

  const loader =
    options.mode === 'ssr' ? mod.getServerSideProps ?? mod.getStaticProps : mod.getStaticProps;

  let props: Record<string, any> = {};
  let statusCode = 200;
  if (typeof loader === 'function') {
    const result = (await loader(ctx)) ?? {};
    if (result.notFound) return { kind: 'notFound' };
    if (result.redirect) {
      return {
        kind: 'redirect',
        destination: result.redirect.destination,
        statusCode: result.redirect.statusCode ?? (result.redirect.permanent ? 308 : 307),
      };
    }
    props = result.props ?? {};
    if (typeof result.statusCode === 'number') statusCode = result.statusCode;
  }

  const pageProps = { ...props, params: ctx.params, query: ctx.query, path: ctx.path };
  const content = await renderComponentToHtml(Page, pageProps);

  const read = (getter: string, field: string, fallback: any) =>
    typeof Page[getter] === 'function' ? Page[getter](pageProps) : Page[field] ?? fallback;

  const html = generateDocument(content, {
    ...options.document,
    title: read('getTitle', 'title', options.document?.title ?? 'Baraqex App'),
    description: read('getDescription', 'description', options.document?.description ?? ''),
    meta: { ...(options.document?.meta ?? {}), ...read('getMeta', 'meta', {}) },
    initialData: { props, params: ctx.params, path: ctx.path },
    componentName: pageComponentName(match.route.file, options.pagesDir),
  });

  return { kind: 'html', html, statusCode, props };
}
