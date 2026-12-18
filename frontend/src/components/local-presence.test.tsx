import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LocalPresence } from "./local-presence";

type Source = { url: string; readyState: number; close: ReturnType<typeof vi.fn>; onerror: (() => void) | null };
let sources: Source[];

beforeEach(() => {
  vi.useFakeTimers();
  sources = [];
  const FakeEventSource = vi.fn(function (this: Source, url: string) {
    Object.assign(this, { url, readyState: 0, close: vi.fn(), onerror: null });
    sources.push(this);
  });
  Object.assign(FakeEventSource, { CONNECTING: 0, OPEN: 1, CLOSED: 2 });
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("holds /api/presence open while the page is open", () => {
  const { unmount } = render(<LocalPresence />);
  expect(sources.map((s) => s.url)).toEqual(["/api/presence"]);
  unmount();
  expect(sources[0].close).toHaveBeenCalled();
});

it("opens it again when the browser gave up on it", () => {
  render(<LocalPresence />);
  sources[0].readyState = 0; // a dropped stream: the browser retries by itself
  act(() => sources[0].onerror?.());
  act(() => { vi.advanceTimersByTime(10_000); });
  expect(sources).toHaveLength(1);
  sources[0].readyState = 2; // an error answer, e.g. 502 while LocalClip starts: closed for good
  act(() => sources[0].onerror?.());
  act(() => { vi.advanceTimersByTime(3_000); });
  expect(sources).toHaveLength(2);
});

it("stops retrying once the page is gone", () => {
  const { unmount } = render(<LocalPresence />);
  sources[0].readyState = 2;
  act(() => sources[0].onerror?.());
  unmount();
  act(() => { vi.advanceTimersByTime(10_000); });
  expect(sources).toHaveLength(1);
});
