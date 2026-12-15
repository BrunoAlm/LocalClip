"use client";

import { useEffect } from "react";

/** Keeps /api/presence open while this page is: LocalClip stops itself once no page or app window is open. */
export function LocalPresence() {
  useEffect(() => {
    const source = new EventSource("/api/presence");
    return () => source.close();
  }, []);

  return null;
}
