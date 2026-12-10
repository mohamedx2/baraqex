import { renderToString, renderToStream, renderToStringWithData } from '../../src/core/server-renderer.js';
import { ErrorBoundary } from '../../src/core/error-boundary.js';
import { jsx as h } from '../../src/core/jsx-runtime.js';
import { createContext, useContext } from '../../src/core/context.js';

const Boom = () => { throw new Error('kaboom'); };

describe('ErrorBoundary (SSR)', () => {
  it('renders the fallback when a child throws, keeping siblings', () => {
    const errors: string[] = [];
    const html = renderToString(
      h('div', null,
        h('p', null, 'before'),
        h(ErrorBoundary, { fallback: (e: Error) => h('em', null, 'failed: ' + e.message), onError: (e: Error) => errors.push(e.message) },
          h('span', null, 'partial'), h(Boom, null)),
        h('p', null, 'after'))
    );
    expect(html).toBe('<div><p>before</p><em>failed: kaboom</em><p>after</p></div>');
    expect(errors).toEqual(['kaboom']);
  });

  it('accepts a plain element fallback and renders children when nothing throws', () => {
    expect(renderToString(h(ErrorBoundary, { fallback: h('i', null, 'x') }, h(Boom, null)))).toBe('<i>x</i>');
    expect(renderToString(h(ErrorBoundary, { fallback: 'x' }, h('b', null, 'ok')))).toBe('<b>ok</b>');
  });

  it('nested boundaries catch at the closest level', () => {
    const html = renderToString(
      h(ErrorBoundary, { fallback: 'outer' },
        h('div', null, h(ErrorBoundary, { fallback: 'inner' }, h(Boom, null))))
    );
    expect(html).toBe('<div>inner</div>');
  });

  it('keeps context balanced when a provider subtree throws', () => {
    const Ctx = createContext('default');
    const Read = () => h('span', null, useContext(Ctx));
    const html = renderToString(
      h('div', null,
        h(ErrorBoundary, { fallback: 'caught' }, h(Ctx.Provider, { value: 'inner' }, h(Boom, null))),
        h(Read, null))
    );
    expect(html).toBe('<div>caught<span>default</span></div>');
  });

  it('without a boundary, errors propagate instead of producing a broken page', () => {
    expect(() => renderToString(h('div', null, h(Boom, null)))).toThrow('kaboom');
  });
});

describe('renderToStream', () => {
  it('yields multiple chunks that join to the same HTML as renderToString', async () => {
    const tree = h('ul', null, Array.from({ length: 200 }, (_, i) => h('li', { key: i }, 'item ' + i)));
    const chunks: string[] = [];
    for await (const chunk of renderToStream(tree, { chunkSize: 512 })) chunks.push(chunk);
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.join('')).toBe(renderToString(tree));
  });

  it('starts yielding before later components render', async () => {
    const order: string[] = [];
    const Late = () => { order.push('late rendered'); return 'late'; };
    const tree = h('div', null, h('p', null, 'x'.repeat(100)), h(Late, null));
    for await (const chunk of renderToStream(tree, { chunkSize: 50 })) {
      order.push('chunk');
      void chunk;
    }
    expect(order[0]).toBe('chunk');
    expect(order).toContain('late rendered');
  });
});

describe('renderToStringWithData', () => {
  it('returns html, the data and a safe script tag', () => {
    const data = { user: '</script><b>x</b>', n: 1 };
    const result = renderToStringWithData(h('p', null, 'hi'), data);
    expect(result.html).toBe('<p>hi</p>');
    expect(result.data).toBe(data);
    expect(result.script).not.toMatch(/<\/script><b>/);
    const json = result.script.match(/^<script id="__APP_DATA__" type="application\/json">([\s\S]*)<\/script>$/)![1];
    expect(JSON.parse(json)).toEqual(data);
  });
});
