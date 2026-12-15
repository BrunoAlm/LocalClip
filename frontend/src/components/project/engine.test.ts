import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { clockStep, driftLimit, Engine, playerRate, PREVIEW_RATES } from "./engine";

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

const fakeCanvas = () => ({ getContext: () => ({}) }) as unknown as HTMLCanvasElement;

it("offers normal speed and the fast preview speeds", () => {
  expect(PREVIEW_RATES).toEqual([1, 2, 4, 6]);
});

it("moves the clock by the preview speed", () => {
  expect(clockStep(16, 1)).toBeCloseTo(0.016);
  expect(clockStep(16, 4)).toBeCloseTo(0.064);
  // A stalled frame still advances at most a tenth of a second of real time.
  expect(clockStep(1000, 6)).toBeCloseTo(0.6);
});

it("speeds players up on top of the clip's own speed, within what browsers play", () => {
  expect(playerRate(1, 6)).toBe(6);
  expect(playerRate(1.5, 4)).toBe(6);
  expect(playerRate(4, 6)).toBe(16);
});

it("lets players drift further before a seek when playing fast", () => {
  expect(driftLimit(1)).toBeCloseTo(0.3);
  expect(driftLimit(6)).toBeCloseTo(1.8);
});

it("keeps only the offered speeds and tells listeners", () => {
  const engine = new Engine(fakeCanvas(), "/api");
  const heard = vi.fn();
  engine.subscribe(heard);
  expect(engine.rate).toBe(1);
  engine.setRate(4);
  expect(engine.rate).toBe(4);
  expect(heard).toHaveBeenCalled();
  engine.setRate(3);
  expect(engine.rate).toBe(4);
});
