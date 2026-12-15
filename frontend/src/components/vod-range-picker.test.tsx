import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { VodRangePicker } from "./vod-range-picker";

const KICK = "https://kick.com/c/videos/01a275e2-ab58-7964-a202-5473389c3d50";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function showFor(url: string, reply: Response) {
  const fetchMock = vi.fn().mockResolvedValue(reply);
  vi.stubGlobal("fetch", fetchMock);
  const onChange = vi.fn();
  render(<VodRangePicker url={url} onChange={onChange} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  return { fetchMock, onChange };
}

const info = { site: "kick", id: "x", title: "Big stream", duration: 22360, thumbnail: null, is_clip: false };

it("shows the VOD's length and reports the typed period", async () => {
  const { fetchMock, onChange } = await showFor(KICK, Response.json(info));
  expect(fetchMock).toHaveBeenCalledWith(`/api/tasks/stream/info?url=${encodeURIComponent(KICK)}`, expect.anything());
  expect(screen.getByText("Big stream")).toBeInTheDocument();
  expect(screen.getByText("6:12:40")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Period start"), { target: { value: "1:02:34" } });
  fireEvent.change(screen.getByLabelText("Period end"), { target: { value: "2:42:06" } });
  expect(onChange).toHaveBeenLastCalledWith({ start: 3754, end: 9726 }, true);
  expect(screen.getByText("1:39:32 selected")).toBeInTheDocument();
});

it("blocks a bad period and says why", async () => {
  const { onChange } = await showFor(KICK, Response.json(info));
  fireEvent.change(screen.getByLabelText("Period end"), { target: { value: "0:05" } });
  expect(onChange).toHaveBeenLastCalledWith(null, false);
  expect(screen.getByText("Pick at least 10 seconds")).toBeInTheDocument();
});

it("leaves the whole VOD when the lookup fails", async () => {
  const { onChange } = await showFor(KICK, Response.json({ detail: "Could not read this video: 404" }, { status: 502 }));
  expect(screen.getByText("Could not read this video: 404")).toBeInTheDocument();
  expect(onChange).toHaveBeenLastCalledWith(null, true);
});

it("stays out of the way for other links", async () => {
  const { fetchMock } = await showFor("https://youtu.be/abcdefghijk", Response.json(info));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Period start")).toBeNull();
});

it("keeps blocking when a garbled start stays and the end is edited", async () => {
  const { onChange } = await showFor(KICK, Response.json(info));
  fireEvent.change(screen.getByLabelText("Period start"), { target: { value: "abc" } });
  fireEvent.change(screen.getByLabelText("Period end"), { target: { value: "2:00:00" } });
  expect(onChange).toHaveBeenLastCalledWith(null, false);
});
