"use client";
import { useRef } from "react";

import { clampTimelineHeight, defaultTimelineHeight, TIMELINE_KEY } from "./layout";

/** The timeline's top edge: drag it to resize the timeline (saved for next time), double-click for the default. */
export function TimelineResizeHandle({ height, onResize }: { height: number | null; onResize: (height: number) => void }) {
  const start = useRef<{ y: number; height: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Drag to resize the timeline"
      title="Drag to resize the timeline (double-click: default size)"
      className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize transition-colors hover:bg-brand/40"
      style={{ touchAction: "none" }}
      onPointerDown={(event) => {
        start.current = { y: event.clientY, height: height ?? event.currentTarget.parentElement!.getBoundingClientRect().height };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const from = start.current;
        if (from) onResize(clampTimelineHeight(from.height - (event.clientY - from.y), window.innerHeight));
      }}
      onPointerUp={(event) => {
        // From the release point, not the `height` prop: the last move may not have rendered yet.
        const from = start.current;
        if (!from) return;
        start.current = null;
        const final = clampTimelineHeight(from.height - (event.clientY - from.y), window.innerHeight);
        onResize(final);
        localStorage.setItem(TIMELINE_KEY, String(final));
      }}
      onDoubleClick={() => {
        localStorage.removeItem(TIMELINE_KEY);
        onResize(defaultTimelineHeight(window.innerHeight));
      }}
    />
  );
}
