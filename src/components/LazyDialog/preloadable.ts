/**
 * A lazily loaded component that can be preloaded (v0.10.1, item 2).
 *
 * React.lazy suspends on its first render even when the module has already
 * arrived (it learns that from a promise callback), so a preloaded dialog
 * would still flash its placeholder for a moment. Once `preload()` (or a
 * first render) has the module, `Component` renders it directly.
 */
import { createElement, lazy, type FunctionComponent, type ReactNode } from 'react';

/** The dialogs are plain function components. */
type Dialog<P> = (props: P) => ReactNode;

export function preloadable<P extends object>(
  load: () => Promise<{ default: Dialog<P> }>,
): { Component: Dialog<P>; preload: () => Promise<void> } {
  let loaded: Dialog<P> | null = null;
  let pending: Promise<{ default: Dialog<P> }> | null = null;
  const start = () => {
    if (!pending) {
      pending = load().then(
        (m) => {
          loaded = m.default;
          return m;
        },
        (err: unknown) => {
          pending = null; // a later attempt may work (offline → online)
          throw err;
        },
      );
    }
    return pending;
  };
  const Lazy = lazy(start);
  function Component(props: P) {
    // createElement's overloads cannot relate a generic P to its own props
    // type; the target takes exactly P.
    const target = (loaded ?? Lazy) as unknown as FunctionComponent<object>;
    return createElement(target, props);
  }
  return { Component, preload: () => start().then(() => undefined) };
}
