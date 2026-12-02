/**
 * @jest-environment jsdom
 *
 * Regression tests for SVG / MathML rendering.
 *
 * Before the fix, createElement() always used document.createElement(), so
 * <svg>, <path>, … were created in the HTML namespace as inert
 * HTMLUnknownElements and inline SVG icons never drew anything.
 */

import { jsx, createElement, createElementSync, Fragment } from '../../src/core/jsx-runtime.js';
import { renderToString } from '../../src/core/server-renderer.js';
import { SVG_NS, MATHML_NS, XLINK_NS, svgAttribute } from '../../src/core/svg.js';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

const icon = () =>
  jsx('svg', { viewBox: '0 0 16 16', width: '16', height: '16', className: 'icon' },
    jsx('path', { d: 'M4 12L12 4', strokeWidth: '1.6', strokeLinecap: 'round', fill: 'none' }),
    jsx('use', { xlinkHref: '#sprite' })
  );

describe.each([
  ['createElement', async (v: any) => (await createElement(v)) as Element],
  ['createElementSync', async (v: any) => createElementSync(v) as Element]
])('%s with SVG', (_name, build) => {
  test('creates <svg> and its descendants in the SVG namespace', async () => {
    const svg = await build(icon());
    expect(svg.namespaceURI).toBe(SVG_NS);
    expect(svg.querySelector('path')!.namespaceURI).toBe(SVG_NS);
    expect(svg.querySelector('use')!.namespaceURI).toBe(SVG_NS);
    expect(svg).toBeInstanceOf(SVGSVGElement);
  });

  test('keeps camelCase SVG attributes and kebab-cases presentation props', async () => {
    const svg = await build(icon());
    expect(svg.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(svg.getAttribute('class')).toBe('icon');
    const path = svg.querySelector('path')!;
    expect(path.getAttribute('stroke-width')).toBe('1.6');
    expect(path.getAttribute('stroke-linecap')).toBe('round');
    expect(path.hasAttribute('strokeWidth')).toBe(false);
  });

  test('accepts kebab-case attributes as written', async () => {
    const el = await build(jsx('svg', {}, jsx('path', { 'stroke-width': '2' })));
    expect(el.querySelector('path')!.getAttribute('stroke-width')).toBe('2');
  });

  test('puts xlink:href in the XLink namespace', async () => {
    const use = (await build(icon())).querySelector('use')!;
    expect(use.getAttributeNS(XLINK_NS, 'href')).toBe('#sprite');
  });

  test('namespace flows through components and fragments', async () => {
    const Dot = () => jsx(Fragment, {}, jsx('circle', { r: '2' }), [jsx('rect', { width: '1' })]);
    const svg = await build(jsx('svg', {}, jsx('g', {}, jsx(Dot, {}))));
    expect(svg.querySelector('circle')!.namespaceURI).toBe(SVG_NS);
    expect(svg.querySelector('rect')!.namespaceURI).toBe(SVG_NS);
  });

  test('<foreignObject> children go back to the HTML namespace', async () => {
    const svg = await build(
      jsx('svg', {}, jsx('foreignObject', {}, jsx('div', { className: 'html' }, 'hi')))
    );
    expect(svg.querySelector('foreignObject')!.namespaceURI).toBe(SVG_NS);
    const div = svg.querySelector('div')!;
    expect(div.namespaceURI).toBe(HTML_NS);
    expect(div).toBeInstanceOf(HTMLDivElement);
  });

  test('<math> is created in the MathML namespace', async () => {
    const math = await build(jsx('math', {}, jsx('mi', {}, 'x')));
    expect(math.namespaceURI).toBe(MATHML_NS);
    expect(math.querySelector('mi')!.namespaceURI).toBe(MATHML_NS);
  });

  test('HTML elements are unaffected (camelCase attrs are not rewritten)', async () => {
    const div = await build(jsx('div', { className: 'a', tabIndex: '0', 'data-x': '1' }));
    expect(div.namespaceURI).toBe(HTML_NS);
    expect(div.getAttribute('class')).toBe('a');
    expect(div.getAttribute('tabindex')).toBe('0');
    expect(div.getAttribute('data-x')).toBe('1');
  });

  test('event handlers still attach to SVG elements', async () => {
    let clicks = 0;
    const svg = await build(jsx('svg', { onClick: () => clicks++ }));
    svg.dispatchEvent(new MouseEvent('click'));
    expect(clicks).toBe(1);
  });
});

describe('svgAttribute', () => {
  test.each([
    ['strokeWidth', 'stroke-width'],
    ['fillOpacity', 'fill-opacity'],
    ['viewBox', 'viewBox'],
    ['preserveAspectRatio', 'preserveAspectRatio'],
    ['stroke-width', 'stroke-width'],
    ['xlinkHref', 'xlink:href'],
    ['xmlSpace', 'xml:space'],
    ['d', 'd']
  ])('%s → %s', (prop, attr) => {
    expect(svgAttribute(prop).name).toBe(attr);
  });
});

describe('renderToString with SVG', () => {
  test('maps SVG prop names the same way as the DOM renderer', () => {
    const html = renderToString(icon());
    expect(html).toContain('viewBox="0 0 16 16"');
    expect(html).toContain('stroke-width="1.6"');
    expect(html).toContain('stroke-linecap="round"');
    expect(html).toContain('xlink:href="#sprite"');
    expect(html).not.toContain('strokeWidth');
  });

  test('server HTML parses back into real SVG elements', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(icon());
    const path = host.querySelector('path')!;
    expect(path.namespaceURI).toBe(SVG_NS);
    expect(path.getAttribute('stroke-width')).toBe('1.6');
  });

  test('does not rewrite camelCase props outside SVG', () => {
    expect(renderToString(jsx('div', { dataFoo: 'x' }))).toContain('dataFoo="x"');
  });
});
