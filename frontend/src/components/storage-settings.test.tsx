import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StorageSettings } from "./storage-settings";

const GB = 2 ** 30;
const OLD = "C:\\Users\\B\\AppData\\Local\\LocalClip\\.localclip\\data";
const info = (over: object = {}) => ({ path: OLD, size_bytes: 11 * GB, free_bytes: 175 * GB, moving: false, busy: false, ...over });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function serve(gets: object[], posts: Record<string, Response> = {}) {
  const calls: Array<[string, RequestInit | undefined]> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (init?.method === "POST") return posts[url] ?? Response.json({});
    return Response.json(gets.length > 1 ? gets.shift() : gets[0]);
  }));
  return calls;
}
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(10); });

it("shows where the files are and how much they take", async () => {
  serve([info()]);
  render(<StorageSettings />);
  await flush();
  expect(screen.getByText(OLD)).toBeInTheDocument();
  expect(screen.getByText("11.0 GB used · 175.0 GB free on this drive")).toBeInTheDocument();
});

it("fills the folder from Windows' folder picker", async () => {
  serve([info()], { "/api/storage/choose": Response.json({ path: "D:\\LocalClip" }) });
  render(<StorageSettings />);
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Choose folder…" }));
  await flush();
  expect(screen.getByLabelText("New folder")).toHaveValue("D:\\LocalClip");
});

it("says where the folder picker is while it is open", async () => {
  let answer: (response: Response) => void = () => {};
  vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) =>
    init?.method === "POST" ? new Promise<Response>((resolve) => { answer = resolve; }) : Promise.resolve(Response.json(info()))));
  render(<StorageSettings />);
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Choose folder…" }));
  await flush();
  expect(screen.getByText(/A Windows folder window opened/)).toBeInTheDocument();
  await act(async () => { answer(Response.json({ path: null })); await vi.advanceTimersByTimeAsync(10); });
  expect(screen.queryByText(/A Windows folder window opened/)).not.toBeInTheDocument();
});

it("says why a folder can't be used", async () => {
  serve([info()], { "/api/storage/move": Response.json({ detail: "Pick an empty or new folder" }, { status: 400 }) });
  render(<StorageSettings />);
  await flush();
  fireEvent.change(screen.getByLabelText("New folder"), { target: { value: "D:\\Full" } });
  fireEvent.click(screen.getByRole("button", { name: "Move here" }));
  await flush();
  expect(screen.getByText("Pick an empty or new folder")).toBeInTheDocument();
});

it("moves, waits for LocalClip to come back in the new folder, then reloads", async () => {
  // GETs: the folder before, LocalClip down while moving, then back in the new folder.
  const calls: Array<[string, RequestInit | undefined]> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (init?.method === "POST") return Response.json({ started: true, target: "D:\\LocalClip" });
    const next = calls.filter(([, i]) => !i?.method).length;
    if (next === 2) throw new Error("down");
    return Response.json(next === 1 ? info() : info({ path: "D:\\LocalClip" }));
  }));
  const reload = vi.fn();
  render(<StorageSettings onReload={reload} />);
  await flush();
  fireEvent.change(screen.getByLabelText("New folder"), { target: { value: "D:\\LocalClip" } });
  fireEvent.click(screen.getByRole("button", { name: "Move here" }));
  await flush();
  expect(calls.find(([url]) => url === "/api/storage/move")?.[1]?.body).toBe(JSON.stringify({ path: "D:\\LocalClip" }));
  expect(screen.getByText("Moving your files to D:\\LocalClip…")).toBeInTheDocument();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(reload).toHaveBeenCalled();
});

it("waits while clips are being made", async () => {
  serve([info({ busy: true })]);
  render(<StorageSettings />);
  await flush();
  fireEvent.change(screen.getByLabelText("New folder"), { target: { value: "D:\\LocalClip" } });
  expect(screen.getByRole("button", { name: "Move here" })).toBeDisabled();
  expect(screen.getByText("Wait for the clips being made to finish")).toBeInTheDocument();
});
