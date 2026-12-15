import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TIMELINE_KEY } from "./layout";
import { TimelineResizeHandle } from "./timeline-resize";

afterEach(() => localStorage.clear());

function setup(height: number) {
  const onResize = vi.fn();
  render(<TimelineResizeHandle height={height} onResize={onResize} />);
  const handle = screen.getByRole("separator", { name: "Drag to resize the timeline" });
  handle.setPointerCapture = vi.fn();
  return { handle, onResize };
}

it("saves where the drag ends, even when the last move hasn't rendered yet", () => {
  const { handle, onResize } = setup(300);
  fireEvent.pointerDown(handle, { clientY: 500, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientY: 450, pointerId: 1 });
  expect(onResize).toHaveBeenLastCalledWith(350);
  // Released further up before the parent re-rendered with 350: the height prop is still 300.
  fireEvent.pointerUp(handle, { clientY: 400, pointerId: 1 });
  expect(onResize).toHaveBeenLastCalledWith(400);
  expect(localStorage.getItem(TIMELINE_KEY)).toBe("400");
});

it("goes back to the default size on double-click", () => {
  localStorage.setItem(TIMELINE_KEY, "500");
  const { handle, onResize } = setup(500);
  fireEvent.doubleClick(handle);
  expect(localStorage.getItem(TIMELINE_KEY)).toBeNull();
  expect(onResize).toHaveBeenLastCalledWith(Math.round(window.innerHeight * 0.38));
});
