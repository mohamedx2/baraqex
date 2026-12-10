import { jsx as classic } from '../../src/core/jsx-runtime.js';
import { jsx, jsxs, jsxDEV, Fragment } from '../../src/jsx-runtime.js';
import { renderToString } from '../../src/core/server-renderer.js';

describe('automatic JSX runtime (jsxImportSource: "baraqex")', () => {
  it('treats the third argument as the key, not a child', () => {
    const node = jsx('li', { children: 'x' }, 'a');
    expect(node).toEqual({ type: 'li', props: { children: 'x' }, key: 'a' });
  });

  it('produces the same vnode as the classic factory', () => {
    expect(jsxs('ul', { children: ['a', 'b'] })).toEqual(classic('ul', null, 'a', 'b'));
  });

  it('jsxDEV matches jsx', () => {
    expect(jsxDEV('p', { id: 'i', children: 'c' }, 'k', false)).toEqual(jsx('p', { id: 'i', children: 'c' }, 'k'));
  });

  it('renders fragments', () => {
    expect(renderToString(jsx(Fragment, { children: [jsx('b', { children: 1 }), 'x'] }))).toBe('<b>1</b>x');
  });
});
