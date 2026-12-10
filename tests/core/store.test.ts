import { createStore, combineReducers, createSlice, createAction, thunk, type Middleware, type Action } from '../../src/core/store.js';

type Counter = { n: number };
const counter = (state: Counter, action: Action): Counter =>
  action.type === 'inc' ? { n: state.n + (action.payload ?? 1) } : state;

describe('createStore', () => {
  it('dispatches, notifies and unsubscribes', () => {
    const store = createStore(counter, { n: 0 });
    const seen: number[] = [];
    const off = store.subscribe(() => seen.push(store.getState().n));
    store.dispatch({ type: 'inc' });
    store.dispatch({ type: 'inc', payload: 5 });
    off();
    store.dispatch({ type: 'inc' });
    expect(seen).toEqual([1, 6]);
    expect(store.getState().n).toBe(7);
  });

  it('routes dispatches made inside thunks through the whole middleware chain', () => {
    const logged: string[] = [];
    const log: Middleware<Counter> = () => next => action => {
      if (typeof action !== 'function') logged.push(action.type);
      next(action);
    };
    const store = createStore(counter, { n: 0 }, [thunk, log]);
    logged.length = 0;
    store.dispatch(((dispatch: (a: Action) => void) => { dispatch({ type: 'inc' }); }) as any);
    expect(store.getState().n).toBe(1);
    expect(logged).toEqual(['inc']);
  });

  it('replaceReducer swaps the reducer, including from middleware', () => {
    const double = (s: Counter, a: Action) => (a.type === 'inc' ? { n: s.n + 2 } : s);
    let api: any;
    const capture: Middleware<Counter> = store => { api = store; return next => action => next(action); };
    const store = createStore(counter, { n: 0 }, [capture]);
    api.replaceReducer(double);
    store.dispatch({ type: 'inc' });
    expect(store.getState().n).toBe(2);
  });
});

describe('combineReducers / createSlice / createAction', () => {
  it('combines slices and keeps identity when unchanged', () => {
    const todos = createSlice({
      name: 'todos',
      initialState: [] as string[],
      reducers: { add: (s: string[], a: Action<string>) => [...s, a.payload!] },
    });
    const root = combineReducers({ todos: todos.reducer, count: counter });
    const store = createStore(root, { todos: [], count: { n: 0 } });
    const before = store.getState();
    store.dispatch({ type: 'noop' });
    expect(store.getState()).toBe(before);
    store.dispatch(todos.actions.add('write tests'));
    expect(store.getState().todos).toEqual(['write tests']);
  });

  it('createAction builds and matches actions', () => {
    const inc = createAction<number>('inc');
    expect(inc(2)).toEqual({ type: 'inc', payload: 2 });
    expect(inc.match({ type: 'inc' })).toBe(true);
    expect(inc.match({ type: 'dec' })).toBe(false);
  });
});
