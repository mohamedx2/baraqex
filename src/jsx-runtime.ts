/**
 * Automatic JSX runtime for Baraqex.
 *
 * Used by TypeScript / esbuild / Babel / SWC when configured with
 *   "jsx": "react-jsx", "jsxImportSource": "baraqex"
 *
 * The automatic transform calls `jsx(type, props, key)` with children already
 * placed in `props.children` — unlike the classic `jsx(type, props, ...children)`
 * factory exported from the main entry. Both produce identical VNodes.
 */

import type { VNode } from './core/types.js';
import { Fragment } from './core/jsx-runtime.js';

export { Fragment };

export function jsx(type: string | Function, props: any, key?: string | number): VNode {
  const { key: propsKey, ...rest } = props || {};
  return { type, props: rest, key: key ?? propsKey };
}

export const jsxs = jsx;

export function jsxDEV(
  type: string | Function,
  props: any,
  key?: string | number,
  _isStaticChildren?: boolean,
  _source?: unknown,
  _self?: unknown
): VNode {
  return jsx(type, props, key);
}

export namespace JSX {
  export type Element = VNode;
  export interface ElementChildrenAttribute { children: {} }
  export interface IntrinsicAttributes { key?: string | number }
  export interface IntrinsicElements { [elemName: string]: any }
}
