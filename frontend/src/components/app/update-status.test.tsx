import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { UpdateStatus } from "./update-status";

const CURRENT = { sha: "3f57762aaaa", short: "3f57762", date: "2026-12-15" };
const LATEST = { sha: "9abcdef0000", short: "9abcdef", date: "2026-12-16" };
const status = (over: object = {}) => ({
  current: CURRENT, latest: LATEST, behind: 1, changes: ["feat: speed"], busy: false, updating: false,
  supported: true, error: null, ...over,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function serve(replies: Array<object | Error>) {
  const calls: Array<[string, RequestInit | undefined]> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (init?.method === "POST") return Response.json({ started: true, target: LATEST.sha, short: LATEST.short });
    const next = replies.length > 1 ? replies.shift()! : replies[0];
    if (next instanceof Error) throw next;
    return Response.json(next);
  }));
  return calls;
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(10); });

it("shows the version this PC runs", async () => {
  serve([status({ behind: 0, latest: CURRENT, changes: [] })]);
  render(<UpdateStatus />);
  await flush();
  expect(screen.getByText("Version 3f57762 · 2026-12-15")).toBeInTheDocument();
});

it("updates by itself when the fork is ahead and nothing is running", async () => {
  const calls = serve([status()]);
  render(<UpdateStatus />);
  await flush();
  expect(calls.some(([url, init]) => url === "/api/update" && init?.method === "POST")).toBe(true);
  expect(screen.getByText("Updating LocalClip to 9abcdef…")).toBeInTheDocument();
});

it("waits while clips are being made", async () => {
  const calls = serve([status({ busy: true })]);
  render(<UpdateStatus />);
  await flush();
  expect(calls.some(([, init]) => init?.method === "POST")).toBe(false);
  expect(screen.getByText("Update 9abcdef waits for running jobs")).toBeInTheDocument();
});

it("reloads once the new version is up", async () => {
  serve([status(), new Error("down"), status({ current: LATEST, latest: LATEST, behind: 0 })]);
  const reload = vi.fn();
  render(<UpdateStatus onReload={reload} />);
  await flush();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });  // app down
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });  // back on the new version
  expect(reload).toHaveBeenCalled();
});

it("says so when the update did not apply, and does not retry", async () => {
  const calls = serve([status(), status({ updating: false })]);
  render(<UpdateStatus onReload={vi.fn()} />);
  await flush();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByText("Update failed. See .localclip/update.log")).toBeInTheDocument();
  expect(calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

it("reloads when the fork moved on during the update", async () => {
  const newer = { sha: "1111111aaaa", short: "1111111", date: "2026-12-16" };
  serve([status(), status({ current: newer, latest: newer, behind: 0 })]);
  const reload = vi.fn();
  render(<UpdateStatus onReload={reload} />);
  await flush();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(reload).toHaveBeenCalled();
});
