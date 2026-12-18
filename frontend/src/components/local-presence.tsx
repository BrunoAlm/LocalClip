"use client";

import { useEffect } from "react";

const RETRY_AFTER = 3_000;

/** Keeps /api/presence open while this page is: LocalClip stops itself once no page or app window is open. */
export function LocalPresence() {
  useEffect(() => {
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const open = () => {
      source = new EventSource("/api/presence");
      // The browser retries a dropped stream by itself, but gives up on an error answer (a 502 while LocalClip is
      // still starting): open it again, or LocalClip would think this page was closed.
      source.onerror = () => {
        if (done || source?.readyState !== EventSource.CLOSED) return;
        retry = setTimeout(open, RETRY_AFTER);
      };
    };
    open();
    return () => {
      done = true;
      clearTimeout(retry);
      source?.close();
    };
  }, []);

  return null;
}
