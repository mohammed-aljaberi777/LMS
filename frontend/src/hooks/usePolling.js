/**
 * usePolling — call `callback` every `intervalMs` while the tab is visible.
 *
 *   usePolling(() => refresh(), 10_000);
 *
 * - Pauses when the user switches to another tab (no wasted requests).
 * - Refreshes immediately when they come back, then resumes the interval.
 * - Always calls the LATEST callback (no stale closures).
 *
 * This is how the forum gets "live" updates without WebSockets.
 */

import { useEffect, useRef } from "react";

export default function usePolling(callback, intervalMs = 10_000, enabled = true) {
  const saved = useRef(callback);

  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return undefined;
    let id = null;

    const start = () => {
      if (id == null) id = setInterval(() => saved.current(), intervalMs);
    };
    const stop = () => {
      if (id != null) {
        clearInterval(id);
        id = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        saved.current();
        start();
      }
    };

    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, enabled]);
}
