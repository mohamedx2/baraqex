/**
 * Server-side rendering: virtual DOM → HTML.
 *
 * One generator walks the tree and yields HTML fragments in document order.
 * `renderToString` joins them; `renderToStream` flushes them in chunks as the
 * tree is rendered, so the first bytes reach the client before the whole
 * page is done.
 *
 * Errors thrown by components propagate to the nearest <ErrorBoundary>, or
 * out of the render call if there is none (so servers can answer 500 instead
 * of sending a broken page with status 200).
 */

import { VNode } from './types.js';
import { prepareRender, finishRender } from './hooks.js';
import { getProviderContext } from './context.js';
import { getErrorBoundary, renderFallback } from './error-boundary.js';

type Component = (props: any) => any;

// Attribute names allowed in SSR output (HTML spec "attribute name" subset)
const VALID_ATTR_NAME = /^[a-zA-Z_:][a-zA-Z0-9_:.\-]*$/;

// Self-closing HTML tags
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

/**
 * Render a virtual DOM tree to an HTML string.
 */
export function renderToString(vnode: VNode | any): string {
  prepareRender();
  try {
    let html = '';
    for (const chunk of renderChunks(vnode)) html += chunk;
    return html;
  } finally {
    finishRender();
  }
}

export interface RenderWithDataResult<T> {
  html: string;
  data: T;
  /** `<script id="__APP_DATA__" type="application/json">` tag with the data, safe to embed */
  script: string;
}

/**
 * Render to HTML and serialize `data` for client-side hydration.
 * Read it back in the browser with
 * `JSON.parse(document.getElementById('__APP_DATA__').textContent)`.
 */
export function renderToStringWithData<T = Record<string, unknown>>(
  vnode: VNode | any,
  data: T = {} as T
): RenderWithDataResult<T> {
  const html = renderToString(vnode);
  return {
    html,
    data,
    script: `<script id="__APP_DATA__" type="application/json">${serializeForScript(data)}</script>`,
  };
}

export interface StreamOptions {
  /** Flush once this many characters are buffered (default 16 KB) */
  chunkSize?: number;
}

/**
 * Stream rendering: yields HTML in chunks while the tree is being rendered.
 *
 *   for await (const chunk of renderToStream(<App />)) res.write(chunk);
 */
export async function* renderToStream(vnode: VNode | any, options: StreamOptions = {}): AsyncGenerator<string> {
  const chunkSize = options.chunkSize ?? 16 * 1024;
  let buffer = '';
  prepareRender();
  try {
    for (const chunk of renderChunks(vnode)) {
      buffer += chunk;
      if (buffer.length >= chunkSize) {
        const out = buffer;
        buffer = '';
        yield out;
      }
    }
  } finally {
    finishRender();
  }
  if (buffer) yield buffer;
}

/** JSON for embedding in <script>: valid JSON that can't close the tag. */
export function serializeForScript(data: unknown): string {
  return JSON.stringify(data ?? null)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// ---------------------------------------------------------------------------
// Tree walker
// ---------------------------------------------------------------------------

function* renderChunks(vnode: any): Generator<string> {
  if (vnode === null || vnode === undefined || typeof vnode === 'boolean') return;
  if (typeof vnode === 'number' || typeof vnode === 'string') {
    yield escapeHtml(String(vnode));
    return;
  }
  if (Array.isArray(vnode)) {
    for (const child of vnode) yield* renderChunks(child);
    return;
  }
  if (typeof vnode !== 'object' || vnode.type === undefined) {
    yield escapeHtml(String(vnode));
    return;
  }

  const { type, props } = vnode;

  if (typeof type === 'function') {
    if (type.name === 'Fragment' || (type as unknown) === Symbol.for('react.fragment')) {
      yield* renderChunks(props?.children);
      return;
    }

    const ctx = getProviderContext(type);
    if (ctx) {
      ctx._push(props?.value);
      try {
        yield* renderChunks(props?.children);
      } finally {
        ctx._pop();
      }
      return;
    }

    if (getErrorBoundary(type)) {
      // Render the children fully first so a failure can be replaced by the fallback
      let html: string;
      try {
        html = [...renderChunks(props?.children)].join('');
      } catch (error) {
        yield* renderChunks(renderFallback(props, error));
        return;
      }
      yield html;
      return;
    }

    yield* renderChunks((type as Component)(props || {}));
    return;
  }

  if (typeof type === 'string') {
    yield openTag(type, props);
    if (VOID_ELEMENTS.has(type)) return;
    if (props?.dangerouslySetInnerHTML?.__html != null) {
      yield String(props.dangerouslySetInnerHTML.__html);
    } else {
      yield* renderChunks(props?.children);
    }
    yield `</${type}>`;
    return;
  }

  if (type === Symbol.for('react.fragment')) {
    yield* renderChunks(props?.children);
    return;
  }

  console.warn('Unknown vnode type:', type);
}

function openTag(tag: string, props: any): string {
  let attrs = '';
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key === 'children' || key === 'dangerouslySetInnerHTML' || key === 'ref' || key === 'key') continue;
      if (value === undefined || value === null || value === false) continue;

      let attrName = key;
      let attrValue: any = value;
      if (key === 'className') attrName = 'class';
      else if (key === 'htmlFor') attrName = 'for';
      else if (key === 'tabIndex') attrName = 'tabindex';

      if (attrName.startsWith('on') && typeof value === 'function') continue;
      if (!VALID_ATTR_NAME.test(attrName)) continue;

      if (attrName === 'style' && typeof value === 'object') {
        attrValue = Object.entries(value as Record<string, unknown>)
          .map(([prop, val]) => `${prop.replace(/([A-Z])/g, '-$1').toLowerCase()}: ${val}`)
          .join('; ');
      }

      attrs += value === true ? ` ${attrName}` : ` ${attrName}="${escapeHtml(String(attrValue))}"`;
    }
  }
  return VOID_ELEMENTS.has(tag) ? `<${tag}${attrs} />` : `<${tag}${attrs}>`;
}

/**
 * Escape HTML special characters to prevent XSS
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export default {
  renderToString,
  renderToStringWithData,
  renderToStream
};
