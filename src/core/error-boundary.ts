/**
 * <ErrorBoundary> — catch errors thrown while rendering its children and
 * render a fallback instead.
 *
 *   <ErrorBoundary fallback={(error) => <p>Something went wrong: {error.message}</p>}
 *                  onError={(error) => report(error)}>
 *     <Widget />
 *   </ErrorBoundary>
 *
 * Works in renderToString/renderToStream (SSR), render() and hydrate().
 * Errors thrown later in event handlers or effects are not render errors and
 * are not caught (same as React).
 */

export interface ErrorBoundaryProps {
  /** Element to show, or a function receiving the error */
  fallback?: any | ((error: Error) => any);
  /** Called with the error (e.g. to log or report it) */
  onError?: (error: Error) => void;
  children?: any;
}

export function ErrorBoundary(props: ErrorBoundaryProps): any {
  return props.children;
}
(ErrorBoundary as any)._errorBoundary = true;

/** True if `type` is the ErrorBoundary component. */
export function getErrorBoundary(type: any): boolean {
  return Boolean(type && type._errorBoundary);
}

/** Call onError and produce the fallback vnode for a caught error. */
export function renderFallback(props: ErrorBoundaryProps | undefined, error: unknown): any {
  const err = error instanceof Error ? error : new Error(String(error));
  try {
    props?.onError?.(err);
  } catch {
    // never let a reporting failure mask the original error
  }
  const fallback = props?.fallback;
  return typeof fallback === 'function' ? fallback(err) : fallback ?? null;
}
