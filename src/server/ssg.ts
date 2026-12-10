/**
 * Static site generation (SSG).
 *
 * Renders every page under `pagesDir` to HTML files in `outDir`, using the
 * same pipeline as SSR (see pages.ts). Dynamic pages (`[id]`, `[...slug]`)
 * are generated for each entry returned by their `getStaticPaths()` export;
 * dynamic pages without it are skipped with a warning. The static assets
 * directory is copied into the output so the result can be served by any
 * static host.
 *
 *   import { generateStaticSite } from 'baraqex/server';
 *   await generateStaticSite({ pagesDir: './pages', outDir: './out' });
 */

import fs from 'fs';
import path from 'path';
import { listPages, loadPageModule, renderPage, buildPath, type PageRoute } from './pages.js';
import type { DocumentOptions } from './templates.js';

export interface StaticSiteOptions {
  pagesDir?: string;
  outDir?: string;
  /** Directory copied verbatim into outDir (skipped if missing) */
  staticDir?: string | false;
  /** Write /about as about/index.html (default) or about.html */
  trailingSlash?: boolean;
  /** Remove outDir before generating (default true) */
  clean?: boolean;
  /** Document options applied to every page (scripts, styles, lang, ...) */
  document?: DocumentOptions;
  /** Called after each page is written */
  onPage?: (info: { path: string; file: string }) => void;
}

export interface StaticSiteResult {
  outDir: string;
  pages: { path: string; file: string }[];
  skipped: { pattern: string; reason: string }[];
}

export async function generateStaticSite(options: StaticSiteOptions = {}): Promise<StaticSiteResult> {
  const pagesDir = path.resolve(options.pagesDir ?? './pages');
  const outDir = path.resolve(options.outDir ?? './out');
  const staticDir = options.staticDir === false ? null : path.resolve(options.staticDir ?? './public');
  const trailingSlash = options.trailingSlash ?? true;

  if (!fs.existsSync(pagesDir)) {
    throw new Error(`Pages directory not found: ${pagesDir}`);
  }
  if (outDir === pagesDir || pagesDir.startsWith(outDir + path.sep)) {
    throw new Error('outDir must not contain the pages directory');
  }

  if (options.clean !== false) fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  if (staticDir && fs.existsSync(staticDir)) {
    fs.cpSync(staticDir, outDir, { recursive: true });
  }

  const result: StaticSiteResult = { outDir, pages: [], skipped: [] };
  const routes = listPages(pagesDir);

  for (const route of routes) {
    for (const params of await pathsFor(route, result)) {
      const urlPath = buildPath(route, params);
      const rendered = await renderPage(
        { route, params },
        { path: urlPath, params, query: {} },
        { mode: 'ssg', pagesDir, document: options.document }
      );

      if (rendered.kind === 'notFound') {
        result.skipped.push({ pattern: urlPath, reason: 'getStaticProps returned notFound' });
        continue;
      }

      const html =
        rendered.kind === 'redirect'
          ? redirectHtml(rendered.destination)
          : rendered.html;

      const isNotFoundPage = route.pattern === '/404';
      const file = isNotFoundPage
        ? path.join(outDir, '404.html')
        : outputFile(outDir, urlPath, trailingSlash);

      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, html);
      const info = { path: urlPath, file };
      result.pages.push(info);
      options.onPage?.(info);
    }
  }

  return result;
}

async function pathsFor(route: PageRoute, result: StaticSiteResult): Promise<Record<string, string | string[]>[]> {
  const mod = await loadPageModule(route.file);
  const isStatic = typeof mod.getStaticProps === 'function' || typeof mod.getStaticPaths === 'function';
  if (typeof mod.getServerSideProps === 'function' && !isStatic) {
    result.skipped.push({ pattern: route.pattern, reason: 'uses getServerSideProps (needs a server)' });
    return [];
  }
  if (!route.dynamic) return [{}];
  if (typeof mod.getStaticPaths !== 'function') {
    result.skipped.push({ pattern: route.pattern, reason: 'dynamic page without getStaticPaths()' });
    return [];
  }
  const { paths = [] } = (await mod.getStaticPaths()) ?? {};
  return paths.map((p: any) => (p && typeof p === 'object' && 'params' in p ? p.params : p));
}

function outputFile(outDir: string, urlPath: string, trailingSlash: boolean): string {
  const segments = urlPath.split('/').filter(Boolean).map(decodeURIComponent);
  if (segments.length === 0) return path.join(outDir, 'index.html');
  const file = trailingSlash
    ? path.join(outDir, ...segments, 'index.html')
    : path.join(outDir, ...segments.slice(0, -1), `${segments[segments.length - 1]}.html`);
  const resolved = path.resolve(file);
  if (!resolved.startsWith(outDir + path.sep)) {
    throw new Error(`Refusing to write outside outDir: ${urlPath}`);
  }
  return resolved;
}

function redirectHtml(destination: string): string {
  const safe = destination.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0; url=${safe}"><link rel="canonical" href="${safe}"></head><body><a href="${safe}">Redirecting…</a></body></html>`;
}
