import { renderToString } from '../../src/core/server-renderer.js';
import { jsx as h, Fragment } from '../../src/core/jsx-runtime.js';
import { useState } from '../../src/core/hooks.js';

describe('renderToString', () => {
  it('renders nested elements, attributes and text', () => {
    const html = renderToString(
      h('div', { className: 'box', id: 'x', htmlFor: 'f' }, h('span', null, 'hi'), 42)
    );
    expect(html).toBe('<div class="box" id="x" for="f"><span>hi</span>42</div>');
  });

  it('escapes text and attribute values', () => {
    const html = renderToString(h('p', { title: '"><script>' }, '<b>&</b>'));
    expect(html).toBe('<p title="&quot;&gt;&lt;script&gt;">&lt;b&gt;&amp;&lt;/b&gt;</p>');
  });

  it('drops attribute names that could break out of the tag', () => {
    const html = renderToString(h('p', { '"><img src=x onerror=alert(1)>': 'x', ok: 'y' }));
    expect(html).toBe('<p ok="y"></p>');
  });

  it('renders void elements, boolean attributes and styles', () => {
    expect(renderToString(h('input', { disabled: true, hidden: false, value: 'a' })))
      .toBe('<input disabled value="a" />');
    expect(renderToString(h('div', { style: { backgroundColor: 'red', fontSize: '2px' } })))
      .toBe('<div style="background-color: red; font-size: 2px"></div>');
  });

  it('skips event handlers, refs, null/false children', () => {
    const html = renderToString(h('button', { onClick: () => {}, ref: {} }, null, false, 'go'));
    expect(html).toBe('<button>go</button>');
  });

  it('renders function components with hooks and fragments', () => {
    function Item({ label }: { label: string }) {
      const [n] = useState(3);
      return h(Fragment, null, h('li', null, label), h('li', null, n));
    }
    const html = renderToString(h('ul', null, h(Item, { label: 'a' })));
    expect(html).toBe('<ul><li>a</li><li>3</li></ul>');
  });

  it('supports dangerouslySetInnerHTML', () => {
    expect(renderToString(h('div', { dangerouslySetInnerHTML: { __html: '<i>raw</i>' } })))
      .toBe('<div><i>raw</i></div>');
  });
});

import { createContext, useContext } from '../../src/core/context.js';

describe('context during SSR', () => {
  it('Provider values reach nested consumers and are scoped', () => {
    const Theme = createContext('light');
    const Label = () => h('span', null, useContext(Theme));
    const html = renderToString(
      h('div', null,
        h(Label, null),
        h(Theme.Provider, { value: 'dark' },
          h(Label, null),
          h(Theme.Provider, { value: 'blue' }, h(Label, null)),
          h(Label, null)),
        h(Label, null))
    );
    expect(html).toBe('<div><span>light</span><span>dark</span><span>blue</span><span>dark</span><span>light</span></div>');
  });

  it('Consumer render-prop receives the provided value', () => {
    const User = createContext({ name: 'anon' });
    const html = renderToString(
      h(User.Provider, { value: { name: 'amira' } },
        h(User.Consumer, { children: (u: any) => h('b', null, u.name) }))
    );
    expect(html).toBe('<b>amira</b>');
  });
});
