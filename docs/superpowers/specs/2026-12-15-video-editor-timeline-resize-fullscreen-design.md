# Video editor: resizable timeline and full-screen preview

Small change to the video editor (`/projects`, `frontend/src/components/project/`).

## Intent

- Let the user trade space between the preview and the timeline by dragging the border between them.
- Let the user watch the preview full screen, with the playback controls, and leave with Esc.

## Goals / non-goals

- Goal: drag-to-resize the timeline height; remembered between sessions.
- Goal: a full-screen button at the right end of the preview's control bar.
- Non-goal: resizing the side columns (media bin, tools panel).
- Non-goal: an in-window "focus" mode that only hides panels.

## Approaches

- **Hand-written (picked):** a drag handle and a `requestFullscreen` call, a few lines of React each. No new dependency.
- `react-resizable-panels`: a dependency for a single divider; rejected.
- In-window maximize (hide panels): considered for the full-screen button; the user chose real full screen.

## Design

### 1. Resizable timeline (`workspace.tsx`)

- A thin handle on the top edge of the timeline `<section>`: `cursor: row-resize`, highlighted on hover, pointer capture while dragging.
- The section's fixed `h-[38%] min-h-52` becomes a pixel height from state; the preview keeps `flex-1` and its canvas refits on its own.
- Limits: timeline at least 208 px (today's `min-h-52`); preview area at least ~160 px.
- Double-click on the handle goes back to the default (38% of the window). *(Claude's call)*
- The height is saved in `localStorage` as `localclip-timeline-height`, global (not per project). *(Claude's call)*
- No saved value: start at 38% as today.

### 2. Full-screen preview (`viewer.tsx`)

- A `Maximize` icon button pinned to the right of the control bar; the existing controls stay centred.
- It calls `requestFullscreen()` on the viewer's root (canvas + control bar), so play/pause/seek stay available.
- Esc leaves (browser/WebView2 default). While full screen the icon is `Minimize` and the button calls `exitFullscreen()`.
- State follows `fullscreenchange`, so leaving with Esc updates the icon.
- Shortcut **F** toggles it, added to `SHORTCUTS` in `workspace.tsx`. *(Claude's call)*
- The global keyboard shortcuts already listen on `window`, so Space, arrows, Home/End keep working in full screen.

## Tests

- `viewer.test.tsx`: the button calls `requestFullscreen` / `exitFullscreen` and swaps its label on `fullscreenchange`.
- Resize: the clamping/default helper is a pure function with a unit test.

## Left to the builder

- Exact handle styling, the preview minimum, and where the clamp helper lives.
