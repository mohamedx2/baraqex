/**
 * Regression tests for hook-state persistence across render passes.
 *
 * Component ids must be STABLE between renders and navigation for hook state
 * (useState/useEffect) to persist. Two regressions covered here:
 *
 * 1. Pre-2.0.9: ids were allocated from a counter that was never reset between
 *    passes, so every re-render got fresh ids and all state was lost — any
 *    effect that called setState (e.g. the fullstack template's HomePage on
 *    first load) caused an infinite render→effect→setState→render loop.
 * 2. Post-2.0.9 position-keyed ids (1,2,3…) corrupted state when the tree
 *    changed (page navigation): HomePage at "position 3" and WasmDemo at
 *    "position 3" shared the same slot, so going WASM→Home made HomePage read
 *    WasmDemo's state ("(n || []).map is not a function").
 *
 * The fix keys component state by FUNCTION IDENTITY + occurrence ordinal, which
 * is stable across both re-renders and navigation.
 */

import {
  type RootState,
  createRootState,
  beginRenderPass,
  prepareComponentRender,
  finishRender,
  useState,
  getComponentState
} from '../../src/core/hooks.js';

/** Replicates the top of a render/hydrate pass in renderer.ts. */
function beginPass(root: RootState): void {
  beginRenderPass(root);
}

/** Replicates createElement / hydrateElement entering a function component. */
function renderComponent(root: RootState, type: Function): void {
  prepareComponentRender(root, type);
}

type Component = () => number;

describe('hook state persistence across render passes', () => {
  test('useState keeps its value across re-renders (same tree position)', () => {
    const root = createRootState();

    const component: Component = () => {
      const [count] = useState(0);
      return count;
    };

    beginPass(root);
    renderComponent(root, component);
    const first = component();
    finishRender();

    // Simulate a state update between passes.
    getComponentState(root, getLastId(root)).states[0] = 42;

    beginPass(root);
    renderComponent(root, component);
    const second = component();
    finishRender();

    expect(first).toBe(0);
    expect(second).toBe(42);
  });

  test('useState state does not reset to initial on re-render', () => {
    const root = createRootState();

    let setCountFn: ((v: number) => void) | null = null;
    const component: Component = () => {
      const [count, setCount] = useState(0);
      setCountFn = setCount;
      return count;
    };

    beginPass(root);
    renderComponent(root, component);
    const first = component();
    finishRender();

    setCountFn!(7);

    beginPass(root);
    renderComponent(root, component);
    const second = component();
    finishRender();

    expect(first).toBe(0);
    expect(second).toBe(7);
  });

  test('two pages (different components) do not share state slots', () => {
    const root = createRootState();

    const homePage: Component = () => {
      const [users] = useState('home-users');
      return users.length;
    };
    const wasmDemo: Component = () => {
      const [mode] = useState('goAdd');
      return mode.length;
    };

    const compIds = new Set<number | string>();

    function run(type: Component): number {
      beginPass(root);
      renderComponent(root, type);
      const v = type();
      finishRender();
      compIds.add(getLastId(root));
      return v;
    }

    // Each component reads its OWN state, not the other's.
    expect(run(homePage)).toBe('home-users'.length); // 10
    expect(run(wasmDemo)).toBe('goAdd'.length);      // 5

    // The two components must map to distinct state ids.
    expect(compIds.size).toBe(2);
    // And RootState grew exactly two entries (one per component function).
    expect(root.components.size).toBe(2);
  });

  test('same component keeps its state when rendered on different passes', () => {
    const root = createRootState();

    const pageA: Component = () => {
      const [count, setCount] = useState(1);
      setCount(count + 1);
      return count;
    };
    const pageB: Component = () => {
      const [other] = useState('x');
      return other.length;
    };

    beginPass(root);
    renderComponent(root, pageA);
    const v1 = pageA();
    finishRender();

    beginPass(root);
    renderComponent(root, pageB);
    const v2 = pageB();
    finishRender();

    beginPass(root);
    renderComponent(root, pageA);
    const v3 = pageA();
    finishRender();

    // pageA state persists across navigation even though pageB rendered in
    // between (function-identity keying).
    expect(v1).toBe(1);
    expect(v3).toBe(2);
  });
});

function getLastId(root: RootState): string {
  const entries = [...root.components.keys()];
  return String(entries[entries.length - 1]);
}