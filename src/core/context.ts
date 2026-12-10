/**
 * Context API for passing data through the component tree
 *
 * Uses a context stack to support nested providers of the same context.
 * Each Provider pushes its value onto the stack; useContext reads from the top.
 */

export interface Context<T> {
  Provider: ((props: { value: T; children?: any }) => any) & { _context?: Context<T> };
  Consumer: (props: { children: (value: T) => any }) => any;
  _id: symbol;
  _defaultValue: T;
  /** Used by renderers: make `value` current while a Provider's children render. */
  _push: (value: T) => void;
  _pop: () => void;
  useSelector: <S>(selector: (state: T) => S) => S;
}

/**
 * Context values are scoped by the renderers: when a renderer meets a
 * Provider it calls `_push(value)`, renders the Provider's children, then
 * `_pop()`. The stack lives in the context object itself (not a module-level
 * map), so it keeps working when the app and the renderer come from
 * different bundles of baraqex.
 */
export function createContext<T>(defaultValue: T): Context<T> {
  const stack: T[] = [];
  const current = () => (stack.length > 0 ? stack[stack.length - 1] : defaultValue);

  const Provider = (({ children }: { value: T; children?: any }) => children) as Context<T>['Provider'];

  const context: Context<T> = {
    Provider,
    Consumer: ({ children }: { children: (value: T) => any }) => children(current()),
    _id: Symbol('context'),
    _defaultValue: defaultValue,
    _push: (value: T) => { stack.push(value); },
    _pop: () => { stack.pop(); },
    useSelector: <S>(selector: (state: T) => S) => selector(current()),
  };
  Provider._context = context;
  (context as any)._current = current;
  return context;
}

/** If `type` is a context Provider, return its context. */
export function getProviderContext(type: any): Context<any> | undefined {
  return type && type._context;
}

export function useContext<T>(context: Context<T>): T {
  return (context as any)._current();
}

export function getContextValue<T>(context: Context<T>): T {
  return useContext(context);
}
