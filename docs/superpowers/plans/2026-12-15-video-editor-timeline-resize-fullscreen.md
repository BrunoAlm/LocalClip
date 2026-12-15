# Video editor: resizable timeline and full-screen preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user drag the border between preview and timeline in the video editor, and watch the preview full screen (Esc leaves).

**Architecture:** A pure clamp helper (`layout.ts`) plus a drag handle on the timeline `<section>` in `workspace.tsx`, height saved in `localStorage`. The `Viewer` root goes full screen through the Fullscreen API with a button at the right of its control bar; the workspace's global key handler toggles it with **F**.

**Tech Stack:** Next.js 15 / React 19, Tailwind v4, lucide-react, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-video-editor-timeline-resize-fullscreen-design.md`

## Global Constraints

- No new dependency.
- Timeline minimum 208 px; preview area minimum 160 px; default 38% of the window height.
- `localStorage` key: `localclip-timeline-height` (global, not per project).
- Theme tokens only (`bg-border`, `bg-brand`, ...), no `gray-*`/`white`.
- UI copy in English, like the rest of the editor: `Full screen`, `Exit full screen`, `Drag to resize the timeline`.
- Work on a new branch off `main` (e.g. `feature/editor-timeline-fullscreen`), not on `feature/storage-folder`.
- Checks: `cd frontend && npx tsc --noEmit && pnpm -s lint && pnpm -s vitest run`.

## Review Focus

- Window shrinks after a large saved height → the timeline must still leave the preview 160 px (clamp on load and on window `resize`). Test in Task 1.
- Corrupt or non-numeric `localStorage` value → falls back to the 38% default. Test in Task 1.
- Leaving full screen with Esc (not the button) → icon/label go back to `Full screen` (state follows `fullscreenchange`). Test in Task 2.
- Pressing **F** while typing in the transcript find box or a text clip → must not toggle (the existing input filter in the key handler already covers it; keep the `f` check below that filter). Checked in Task 3 review.
- Dragging over the canvas or a timeline clip → the drag must not start clip moves or seeks (pointer capture on the handle). Checked in Task 3 review.

---

### Task 1: Timeline height helper

**Files:**
- Create: `frontend/src/components/project/layout.ts`
- Test: `frontend/src/components/project/layout.test.ts`

**Interfaces:**
- Produces:
  - `TIMELINE_MIN = 208`, `PREVIEW_MIN = 160`, `TIMELINE_KEY = "localclip-timeline-height"`
  - `clampTimelineHeight(height: number, windowHeight: number): number` — clamps to `[208, windowHeight - 160 - 48]` (48 = editor header); if that max is below 208, returns 208.
  - `defaultTimelineHeight(windowHeight: number): number` — `clampTimelineHeight(Math.round(windowHeight * 0.38), windowHeight)`.
  - `initialTimelineHeight(saved: string | null, windowHeight: number): number` — parses `saved`; non-finite/empty → default; else clamped.

- [ ] **Step 1: Write the failing tests**

```ts
it("keeps the timeline between its minimum and what leaves the preview room", () => {
  expect(clampTimelineHeight(100, 1000)).toBe(208);
  expect(clampTimelineHeight(900, 1000)).toBe(1000 - 160 - 48);
  expect(clampTimelineHeight(400, 1000)).toBe(400);
  expect(clampTimelineHeight(400, 300)).toBe(208);
});
it("starts at 38% without a saved height or with garbage", () => {
  expect(initialTimelineHeight(null, 1000)).toBe(380);
  expect(initialTimelineHeight("abc", 1000)).toBe(380);
  expect(initialTimelineHeight("", 1000)).toBe(380);
});
it("clamps a saved height to the current window", () => {
  expect(initialTimelineHeight("500", 1000)).toBe(500);
  expect(initialTimelineHeight("900", 700)).toBe(700 - 160 - 48);
});
```

- [ ] **Step 2: Run, expect FAIL** — `cd frontend && pnpm -s vitest run src/components/project/layout.test.ts` (module not found).
- [ ] **Step 3: Implement the three functions and constants in `layout.ts`.**
- [ ] **Step 4: Run, expect PASS** (same command).
- [ ] **Step 5: Commit** — `git add frontend/src/components/project/layout.* && git commit -m "feat(editor): timeline height helper"`

### Task 2: Full-screen button in the preview

**Files:**
- Modify: `frontend/src/components/project/viewer.tsx` (imports, root `<div>` ~line 64, control bar ~lines 100-136)
- Test: `frontend/src/components/project/viewer.test.tsx`

**Interfaces:**
- Produces:
  - `export function toggleFullscreen(element: Element | null): void` — if `document.fullscreenElement` → `document.exitFullscreen()`, else `element?.requestFullscreen()`; swallow the returned promise's rejection.
  - `Viewer` gains an optional prop `rootRef?: React.Ref<HTMLDivElement>` attached to its root `<div>` (merge with an internal ref the button uses).

- [ ] **Step 1: Write the failing test** (reuse the existing test's engine/project setup; extract it into a `renderViewer()` helper in the test file)

```ts
it("puts the preview full screen and follows Esc out", () => {
  const { container } = renderViewer();
  const root = container.firstElementChild as HTMLElement;
  root.requestFullscreen = vi.fn(() => Promise.resolve());
  document.exitFullscreen = vi.fn(() => Promise.resolve());

  const button = screen.getByRole("button", { name: "Full screen" });
  expect(button.parentElement!.lastElementChild).toBe(button); // right end of the bar
  fireEvent.click(button);
  expect(root.requestFullscreen).toHaveBeenCalled();

  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: root });
  fireEvent(document, new Event("fullscreenchange"));
  fireEvent.click(screen.getByRole("button", { name: "Exit full screen" }));
  expect(document.exitFullscreen).toHaveBeenCalled();

  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null }); // Esc
  fireEvent(document, new Event("fullscreenchange"));
  expect(screen.getByRole("button", { name: "Full screen" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run, expect FAIL** — `pnpm -s vitest run src/components/project/viewer.test.tsx`.
- [ ] **Step 3: Implement.**
  - State `fullscreen` from `document.fullscreenElement === root`, updated on `document` `fullscreenchange`.
  - Control bar: keep the centred group; add the button at the end with `ml-auto`, and an invisible spacer of the same width at the start (or a 3-column grid) so the centre group stays centred.
  - `ToolButton label={fullscreen ? "Exit full screen" : "Full screen"} shortcut="F" size="icon-sm"`, icon `Maximize` / `Minimize` from lucide-react.
  - Root `<div>` gets `bg-background` so the full-screen view isn't transparent.
- [ ] **Step 4: Run, expect PASS** (both viewer tests).
- [ ] **Step 5: Commit** — `git commit -am "feat(editor): full-screen preview button"`

### Task 3: Drag handle and F shortcut in the workspace

**Files:**
- Modify: `frontend/src/components/project/workspace.tsx` (`SHORTCUTS` ~line 47, key handler ~lines 114-142, `<Viewer>` ~line 199, timeline `<section>` ~line 231)

**Interfaces:**
- Consumes: Task 1 `clampTimelineHeight`, `defaultTimelineHeight`, `initialTimelineHeight`, `TIMELINE_KEY`; Task 2 `toggleFullscreen`, `Viewer`'s `rootRef`.

- [ ] **Step 1: Height state.** `const [timelineHeight, setTimelineHeight] = useState<number | null>(null)`; in an effect set it from `initialTimelineHeight(localStorage.getItem(TIMELINE_KEY), window.innerHeight)` (client only; `null` renders the old `h-[38%]` class to avoid a hydration mismatch). On window `resize`, re-clamp.
- [ ] **Step 2: Section.** Replace `h-[38%] min-h-52` with `style={{ height: timelineHeight ?? undefined }}` (keep `h-[38%]` only while `null`), add `relative`.
- [ ] **Step 3: Handle.** First child of the section: `<div role="separator" aria-orientation="horizontal" aria-label="Drag to resize the timeline" className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize hover:bg-brand/40" />` with pointer handlers: `onPointerDown` → `setPointerCapture`, remember `startY` and start height; `onPointerMove` → `clampTimelineHeight(start - (clientY - startY), innerHeight)`; `onPointerUp` → save `String(height)` to `TIMELINE_KEY`; `onDoubleClick` → `defaultTimelineHeight(innerHeight)`, remove the key.
- [ ] **Step 4: F shortcut.** `const viewerRoot = useRef<HTMLDivElement>(null)`, pass `rootRef={viewerRoot}` to `<Viewer>`; in the key handler after the `if (mod || !engine || !doc) return;` line add `if (key === "f") return done(), toggleFullscreen(viewerRoot.current);`. Add `["F", "Full screen preview (Esc leaves)"]` to `SHORTCUTS`.
- [ ] **Step 5: Checks** — `cd frontend && npx tsc --noEmit && pnpm -s lint && pnpm -s vitest run`; expect all green.
- [ ] **Step 6: Manual check in the app** (`pnpm run dev`, open a project): drag the border up and down, reload (height kept), double-click (back to 38%), shrink the window (preview keeps room); F and the button enter full screen with controls visible, Space plays, Esc leaves and the icon resets; F typed in the transcript Find box does nothing.
- [ ] **Step 7: Commit** — `git commit -am "feat(editor): resizable timeline and F for full screen"`
