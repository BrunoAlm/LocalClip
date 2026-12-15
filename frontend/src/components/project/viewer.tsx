"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { Maximize, Minimize, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { ToolButton } from "@/components/editor/studio-ui";
import { clipEnd, clipValues, docDuration, setLook, timecode, trackOf } from "@/lib/project/document";
import { Engine, PREVIEW_RATES } from "./engine";
import type { Project } from "./use-project";

/** The playhead, refreshed about ten times a second: enough for labels, cheap enough for React. */
export function usePlayhead(engine: Engine | null) {
  const snapshot = useRef({ time: 0, playing: false, rate: 1 });
  return useSyncExternalStore(
    (notify) => engine?.subscribe(notify) ?? (() => {}),
    () => {
      const time = engine ? Math.round(engine.time * 10) / 10 : 0,
        playing = engine?.playing ?? false,
        rate = engine?.rate ?? 1;
      const kept = snapshot.current;
      if (kept.time !== time || kept.playing !== playing || kept.rate !== rate) snapshot.current = { time, playing, rate };
      return snapshot.current;
    },
    () => snapshot.current,
  );
}

/** Puts `element` full screen, or leaves full screen when something already is. Esc leaves too. */
export function toggleFullscreen(element: Element | null) {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else element?.requestFullscreen?.().catch(() => {});
}

/** The preview. Drag a selected overlay or text to move it; scroll over it to resize. */
export function Viewer({
  project,
  selected,
  onEngine,
  engine,
  rootRef,
}: {
  project: Project;
  selected: ReadonlySet<string>;
  engine: Engine | null;
  onEngine: (engine: Engine | null) => void;
  /** The preview and its controls: what goes full screen. */
  rootRef?: Ref<HTMLDivElement>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const doc = project.doc!;
  const { endpoint, update } = project;
  const { time, playing, rate } = usePlayhead(engine);
  const [dragging, setDragging] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const setRoot = useCallback(
    (element: HTMLDivElement | null) => {
      root.current = element;
      if (typeof rootRef === "function") rootRef(element);
      else if (rootRef) rootRef.current = element;
    },
    [rootRef],
  );
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(!!root.current && document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    const created = new Engine(canvas.current!, endpoint);
    onEngine(created);
    return () => {
      onEngine(null);
      created.destroy();
    };
  }, [endpoint, onEngine]);

  // The one selected clip under the playhead that can be moved around the frame.
  const movable = (() => {
    if (selected.size !== 1 || !engine) return null;
    const clip = doc.clips.find((c) => selected.has(c.id));
    if (!clip || trackOf(doc, clip).kind === "audio" || trackOf(doc, clip).locked) return null;
    return clip.start <= engine.time && engine.time < clipEnd(clip) ? clip : null;
  })();
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  return (
    <div ref={setRoot} className="flex h-full min-h-0 flex-col bg-background">
      {/* The canvas fills this box at the project's shape, bigger than its own pixels when there's room (full screen). */}
      <div className="flex min-h-0 flex-1 items-center justify-center bg-black/40 p-3" style={{ containerType: "size" }}>
        <canvas
          ref={canvas}
          aria-label="Preview"
          data-testid="preview"
          className="w-[min(100cqw,calc(100cqh*var(--preview-ratio)))] rounded-sm bg-black shadow-lg"
          style={{
            aspectRatio: `${doc.width} / ${doc.height}`,
            ["--preview-ratio" as string]: Number((doc.width / doc.height).toFixed(4)),
            cursor: movable ? (dragging ? "grabbing" : "move") : "default",
            touchAction: "none",
          }}
          onPointerDown={(event) => {
            if (!movable || !engine) return;
            const v = clipValues(movable, engine.time - movable.start);
            drag.current = { x: event.clientX, y: event.clientY, cx: v.x, cy: v.y };
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (!start || !movable || !engine) return;
            const rect = event.currentTarget.getBoundingClientRect();
            let x = start.cx + (event.clientX - start.x) / rect.width,
              y = start.cy + (event.clientY - start.y) / rect.height;
            // Settle on the centre lines when close.
            if (Math.abs(x - 0.5) < 0.015) x = 0.5;
            if (Math.abs(y - 0.5) < 0.015) y = 0.5;
            const at = engine.time;
            update((d) => setLook(d, movable.id, at, { x, y }), "move-in-frame");
          }}
          onPointerUp={() => {
            drag.current = null;
            setDragging(false);
          }}
          onWheel={(event) => {
            if (!movable || !engine) return;
            const at = engine.time,
              scale = Math.min(10, Math.max(0.05, clipValues(movable, at - movable.start).scale * Math.exp(-event.deltaY * 0.001)));
            update((d) => setLook(d, movable.id, at, { scale }), "scale-in-frame");
          }}
        />
      </div>
      <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-t px-3 py-1.5">
        <span />
        <div className="flex items-center gap-1">
          <ToolButton label="Go to start" shortcut="Home" size="icon-sm" onClick={() => engine?.seek(0)}>
            <SkipBack />
          </ToolButton>
          <ToolButton label={playing ? "Pause" : "Play"} shortcut="Space" size="icon-sm" onClick={() => engine?.toggle()}>
            {playing ? <Pause /> : <Play />}
          </ToolButton>
          <select
            aria-label="Preview speed"
            title="Preview speed (the export plays at normal speed)"
            value={rate}
            onChange={(event) => engine?.setRate(Number(event.target.value))}
            className="h-7 rounded-md border-transparent bg-transparent px-1 text-xs tabular-nums text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            {PREVIEW_RATES.map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>
          <ToolButton label="Go to end" shortcut="End" size="icon-sm" onClick={() => engine?.seek(docDuration(doc))}>
            <SkipForward />
          </ToolButton>
          <span className="ml-2 text-xs tabular-nums text-muted-foreground" data-testid="timecode">
            <b className="text-foreground">{timecode(time)}</b> / {timecode(docDuration(doc))}
          </span>
        </div>
        <div className="flex justify-end">
          <ToolButton
            label={fullscreen ? "Exit full screen" : "Full screen"}
            shortcut="F"
            size="icon-sm"
            onClick={() => toggleFullscreen(root.current)}
          >
            {fullscreen ? <Minimize /> : <Maximize />}
          </ToolButton>
        </div>
      </div>
    </div>
  );
}
