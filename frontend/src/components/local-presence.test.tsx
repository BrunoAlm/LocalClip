import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LocalPresence } from "./local-presence";

afterEach(() => vi.unstubAllGlobals());

it("holds /api/presence open while the page is open", () => {
  const sources: Array<{ url: string; close: ReturnType<typeof vi.fn> }> = [];
  vi.stubGlobal("EventSource", vi.fn(function (this: { url: string; close: () => void }, url: string) {
    this.url = url;
    this.close = vi.fn();
    sources.push(this as never);
  }));
  const { unmount } = render(<LocalPresence />);
  expect(sources.map((s) => s.url)).toEqual(["/api/presence"]);
  unmount();
  expect(sources[0].close).toHaveBeenCalled();
});
