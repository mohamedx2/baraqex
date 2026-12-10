/**
 * Client-side renderer
 *
 * Each render call creates a RootState that holds all hook state for that
 * render tree. The renderer tracks the previous VNode so we can diff on
 * re-renders instead of tearing down the entire DOM.
 */

import { createElement, applyProps, PREV_PROPS, Fragment } from './jsx-runtime.js';
import { getProviderContext } from './context.js';
import { getErrorBoundary, renderFallback } from './error-boundary.js';
import {
  beginRenderPass,
  prepareRender,
  prepareComponentRender,
  finishRender,
  setRenderCallback,
  createRootState,
  cleanupRoot,
  getCurrentRoot,
  type RootState
} from './hooks.js';
import { batchUpdates } from './batch.js';
import { calculatePatches, applyPatches, type Patch } from './vdom.js';
import { VNode } from './types.js';

const isBrowser = typeof document !== 'undefined';

// ---------------------------------------------------------------------------
// Root tracking — maps containers to their roots
// ---------------------------------------------------------------------------

const rootMap = new WeakMap<HTMLElement, RootState>();

// ---------------------------------------------------------------------------
// In-place reconciliation
// ---------------------------------------------------------------------------

/**
 * Flatten virtual children into a sequence where each entry maps to exactly one
 * DOM node (a Text node or an Element). Arrays, Fragments, and function
 * components are unwrapped here; function components are rendered with proper
 * hook bookkeeping so their state ties into the current root.
 */
async function flattenVnodes(vnodes: any, out: any[]): Promise<void> {
  for (const v of vnodes) {
    if (v == null || typeof v === 'boolean') continue;

    if (Array.isArray(v)) {
      await flattenVnodes(v, out);
      continue;
    }

    if (typeof v === 'number' || typeof v === 'string') {
      out.push(v);
      continue;
    }

    if (typeof v === 'object' && 'type' in v && v.props !== undefined) {
      const { type, props } = v;

      if (typeof type === 'function') {
        if (type === Fragment) {
          const children = props?.children;
          if (children != null) {
            await flattenVnodes(Array.isArray(children) ? children : [children], out);
          }
          continue;
        }

        const ctx = getProviderContext(type);
        if (ctx) {
          ctx._push(props?.value);
          try {
            const children = props?.children;
            if (children != null) await flattenVnodes(Array.isArray(children) ? children : [children], out);
          } finally {
            ctx._pop();
          }
          continue;
        }

        if (getErrorBoundary(type)) {
          const mark = out.length;
          try {
            const children = props?.children;
            if (children != null) await flattenVnodes(Array.isArray(children) ? children : [children], out);
          } catch (error) {
            out.length = mark; // drop partial output from the failed subtree
            await flattenVnodes([renderFallback(props, error)], out);
          }
          continue;
        }

        const root = getCurrentRoot() ?? undefined;
        prepareComponentRender(root, type as Function);
        try {
          const result = type(props || {});
          await flattenVnodes(Array.isArray(result) ? result : [result], out);
        } finally {
          finishRender();
        }
        continue;
      }

      out.push({ type, props: props || {} });
      continue;
    }

    out.push(String(v));
  }
}

/**
 * Update an element's props in place, replacing listeners and attributes that
 * changed between renders while preserving the element (and thus focus and
 * the user's DOM state).
 */
function syncProps(element: HTMLElement, props: Record<string, any>): void {
  const prev: Record<string, any> = (element as any)[PREV_PROPS] || {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(props)]);

  for (const key of keys) {
    if (key === 'children') continue;

    const oldValue = prev[key];
    const value = props[key];

    if (Object.is(oldValue, value)) continue;

    if (key === 'className') {
      element.setAttribute('class', String(value));
      if (value == null || value === false) element.removeAttribute('class');
      continue;
    }
    if (key === 'htmlFor') {
      element.setAttribute('for', value == null || value === false ? '' : String(value));
      continue;
    }
    if (key === 'style' && value && typeof value === 'object') {
      if (oldValue && typeof oldValue === 'object') {
        for (const prop of Object.keys(oldValue)) {
          if (!(prop in (value as any))) (element.style as any)[prop] = '';
        }
      }
      Object.assign(element.style, value);
      continue;
    }
    if (key === 'dangerouslySetInnerHTML' && value && (value as any).__html) {
      element.innerHTML = (value as any).__html;
      continue;
    }
    if (key === 'ref') {
      if (typeof value === 'function') value(element);
      else if (value && typeof value === 'object' && 'current' in value) value.current = element;
      continue;
    }
    if (key.startsWith('on')) {
      const eventName = key.slice(2).toLowerCase();
      if (value && typeof value === 'function') {
        if (oldValue && typeof oldValue === 'function' && oldValue !== value) {
          element.removeEventListener(eventName, oldValue as EventListener);
        }
        element.addEventListener(eventName, value as EventListener);
      } else if (oldValue && typeof oldValue === 'function') {
        element.removeEventListener(eventName, oldValue as EventListener);
      }
      continue;
    }
    if (key === 'value') {
      (element as any).value = value == null ? '' : String(value);
      continue;
    }
    if (key === 'checked') {
      (element as any).checked = Boolean(value);
      continue;
    }

    if (value == null || value === false) {
      element.removeAttribute(key);
    } else if (value === true) {
      element.setAttribute(key, '');
    } else {
      element.setAttribute(key, String(value));
    }
  }

  const tracked: Record<string, any> = {};
  for (const key of Object.keys(props)) {
    if (key !== 'children') tracked[key] = props[key];
  }
  (element as any)[PREV_PROPS] = tracked;
}

/**
 * Reconcile an existing element against an intrinsic VNode in place.
 */
async function reconcileElement(element: HTMLElement, vnode: any): Promise<void> {
  syncProps(element, vnode.props || {});

  const children = vnode.props?.children;
  if (children != null) {
    await reconcileChildren(element, Array.isArray(children) ? children : [children]);
  } else if (element.childNodes.length > 0) {
    element.textContent = '';
  }
}

/**
 * Sync a parent's childNodes with a flattened list of virtual children,
 * reusing matching nodes and replacing/removing where structure changed.
 */
async function reconcileChildren(parent: any, childrenVnodes: any): Promise<void> {
  const targets: any[] = [];
  await flattenVnodes(childrenVnodes, targets);

  const dom: any[] = Array.from(parent.childNodes);

  for (let i = 0; i < targets.length; i++) {
    const v = targets[i];
    const existing = dom[i];

    if (typeof v === 'number' || typeof v === 'string') {
      const text = String(v);
      if (existing && existing.nodeType === 3) {
        if (existing.nodeValue !== text) existing.nodeValue = text;
      } else {
        const textNode = document.createTextNode(text);
        if (existing) parent.replaceChild(textNode, existing);
        else parent.appendChild(textNode);
      }
      continue;
    }

    const tagOk =
      existing &&
      existing.nodeType === 1 &&
      (existing as HTMLElement).tagName.toLowerCase() === (v.type as string).toLowerCase();

    if (tagOk) {
      await reconcileElement(existing, v);
    } else {
      const fresh = await createElement(v);
      if (existing) parent.replaceChild(fresh, existing);
      else parent.appendChild(fresh);
    }
  }

  for (let i = dom.length - 1; i >= targets.length; i--) {
    const extra = dom[i];
    if (extra && extra.parentNode === parent) parent.removeChild(extra);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Render a virtual DOM tree into a container element.
 */
export async function render(element: VNode, container: HTMLElement): Promise<void> {
  if (!isBrowser) {
    throw new Error(
      '[baraqex] render() can only be called in a browser. ' +
      'Use renderToString() for server-side rendering.'
    );
  }
  if (!container) {
    throw new Error('[baraqex] render() requires a container element');
  }

  let root = rootMap.get(container);
  if (!root) {
    root = createRootState();
    rootMap.set(container, root);
  }

  await batchUpdates(async () => {
    beginRenderPass(root);
    try {
      setRenderCallback(render as any, element, container);
      await reconcileChildren(container, [element]);
    } finally {
      finishRender();
    }
  });
}

/**
 * Yield every element under `root` in document order (parents before children).
 * Used by hydration to align server-rendered DOM with the VNode tree.
 */
function* walkElements(node: Node): Generator<HTMLElement> {
  for (const child of node.childNodes) {
    if (child.nodeType === 1) {
      yield child as HTMLElement;
      yield* walkElements(child);
    }
  }
}

/**
 * Hydrate a VNode tree onto existing server-rendered DOM.
 *
 * Walks the VNode tree and the existing DOM in lockstep. For each intrinsic
 * element it re-applies props to the matching existing node — which attaches
 * event listeners and normalizes attributes without destroying the DOM — so
 * the flash caused by clearing + re-rendering never happens.
 *
 * Returns false (and leaves the DOM untouched) if the existing DOM can't be
 * matched, so callers can fall back to a full render.
 */
async function hydrateElement(vnode: any, nextElement: () => HTMLElement | null): Promise<boolean> {
  if (vnode == null || typeof vnode === 'boolean') {
    return true;
  }

  if (typeof vnode === 'number' || typeof vnode === 'string') {
    return true;
  }

  if (Array.isArray(vnode)) {
    for (const child of vnode) {
      if (!(await hydrateElement(child, nextElement))) return false;
    }
    return true;
  }

  if (typeof vnode === 'object' && 'type' in vnode && vnode.props !== undefined) {
    const { type, props } = vnode;

    if (typeof type === 'function') {
      if (type === Fragment) {
        const children = props?.children;
        if (children == null) return true;
        return hydrateElement(children, nextElement);
      }

      const ctx = getProviderContext(type);
      if (ctx) {
        ctx._push(props?.value);
        try {
          return await hydrateElement(props?.children, nextElement);
        } finally {
          ctx._pop();
        }
      }

      if (getErrorBoundary(type)) {
        try {
          return await hydrateElement(props?.children, nextElement);
        } catch {
          // DOM no longer matches what the children render: let hydrate() fall
          // back to a full render, where the boundary shows its fallback.
          return false;
        }
      }

      const root = getCurrentRoot() ?? undefined;
      prepareComponentRender(root, type as Function);
      try {
        const result = type(props || {});
        return await hydrateElement(result, nextElement);
      } finally {
        finishRender();
      }
    }

    if (typeof type === 'string') {
      const el = nextElement();
      if (!el) return false;
      if (el.tagName.toLowerCase() !== type.toLowerCase()) return false;

      applyProps(el, props || {});

      const children = props?.children;
      if (children != null) {
        const childArray = Array.isArray(children) ? children : [children];
        for (const child of childArray) {
          if (!(await hydrateElement(child, nextElement))) return false;
        }
      }
      return true;
    }

    return false;
  }

  return true;
}

/**
 * Hydrate server-rendered HTML in place.
 *
 * Attaches event listeners and applies props to the DOM produced by
 * server-side rendering without replacing it, so there is no visual flash
 * between the SSR HTML and an interactive page. Fallback: if the existing DOM
 * can't be matched, performs a fresh render into an empty container.
 */
export async function hydrate(element: VNode, container: HTMLElement): Promise<void> {
  if (!isBrowser) {
    throw new Error('[baraqex] hydrate() can only be called in a browser.');
  }
  if (!container) {
    throw new Error('[baraqex] hydrate() requires a container element');
  }

  // No server-rendered content to hydrate — just render normally.
  if (!container.hasChildNodes()) {
    return render(element, container);
  }

  let root = rootMap.get(container);
  if (!root) {
    root = createRootState();
    rootMap.set(container, root);
  }

  await batchUpdates(async () => {
    beginRenderPass(root);
    try {
      setRenderCallback(render as any, element, container);

      const generator = walkElements(container);
      const nextElement = () => {
        const { value, done } = generator.next();
        return done ? null : value;
      };

      const matched = await hydrateElement(element, nextElement);
      if (!matched) {
        // Structural mismatch — fall back to a fresh render on a clean root.
        const freshRoot = createRootState();
        rootMap.set(container, freshRoot);
        prepareRender(freshRoot);
        setRenderCallback(render as any, element, container);
        const domNode = await createElement(element);
        container.textContent = '';
        container.appendChild(domNode);
        finishRender();
        return;
      }
    } finally {
      finishRender();
    }
  });
}

/**
 * Create a root for React 18+ compatible API.
 */
export function createRoot(container: HTMLElement) {
  const root = createRootState();
  rootMap.set(container, root);

  return {
    render: (element: VNode) => render(element, container),
    unmount: () => {
      cleanupRoot(root);
      rootMap.delete(container);
      container.textContent = '';
    }
  };
}

/**
 * Check if a container has an active root.
 */
export function hasRoot(container: HTMLElement): boolean {
  return rootMap.has(container);
}

export default {
  render,
  hydrate,
  createRoot,
  hasRoot
};
