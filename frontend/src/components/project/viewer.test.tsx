import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { Engine } from "./engine";
import type { Project } from "./use-project";
import { Viewer } from "./viewer";

vi.mock("./engine", async (actual) => {
  const real = await actual<typeof import("./engine")>();
  return { ...real, Engine: class { destroy() {} } };
});

it("has a preview speed picker beside Play/Pause", () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const listeners = new Set<() => void>();
  const engine = {
    time: 0, playing: false, rate: 1,
    subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l); },
    setRate: vi.fn(function (this: { rate: number }, rate: number) { this.rate = rate; listeners.forEach((l) => l()); }),
    toggle: vi.fn(), seek: vi.fn(),
  } as unknown as Engine;
  const project = { doc: { width: 1920, height: 1080, clips: [], tracks: [] }, endpoint: "/api", update: vi.fn() } as unknown as Project;
  render(<TooltipProvider><Viewer project={project} selected={new Set()} engine={engine} onEngine={() => {}} /></TooltipProvider>);

  const picker = screen.getByRole("combobox", { name: "Preview speed" });
  const pause = screen.getByRole("button", { name: "Play" });
  expect(pause.nextElementSibling).toBe(picker);
  expect(picker).toHaveTextContent("1x");
  fireEvent.change(picker, { target: { value: "4" } });
  expect(engine.setRate).toHaveBeenCalledWith(4);
  expect(screen.getByRole("combobox", { name: "Preview speed" })).toHaveTextContent("4x");
  vi.unstubAllGlobals();
});
