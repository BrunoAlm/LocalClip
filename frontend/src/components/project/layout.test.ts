import { expect, it } from "vitest";

import { clampTimelineHeight, initialTimelineHeight } from "./layout";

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
