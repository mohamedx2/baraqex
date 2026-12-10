/** `baraqex/hooks` — hooks only, shares state with the main entry. */
export {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useReducer,
  useLayoutEffect,
  useErrorBoundary,
  useId,
} from './core/hooks.js';
export { createContext, useContext } from './core/context.js';
export { ErrorBoundary } from './core/error-boundary.js';
