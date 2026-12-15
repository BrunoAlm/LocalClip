import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { Engine } from "./engine";
import type { Project } from "./use-project";
import { Viewer } from "./viewer";

vi.mock("./engine", async (actual) => {
  const real = await actual<typeof import("./engine")>();
  return { ...real, Engine: class { destroy() {} } };
});

function renderViewer() {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const listeners = new Set<() => void>();
  const engine = {
    time: 0, playing: false, rate: 1,
    subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l); },
    setRate: vi.fn(function (this: { rate: number }, rate: number) { this.rate = rate; listeners.forEach((l) => l()); }),
    toggle: vi.fn(), seek: vi.fn(),
  } as unknown as Engine;
  const project = { doc: { width: 1920, height: 1080, clips: [], tracks: [] }, endpoint: "/api", update: vi.fn() } as unknown as Project;
  const view = render(<TooltipProvider><Viewer project={project} selected={new Set()} engine={engine} onEngine={() => {}} /></TooltipProvider>);
  return { ...view, engine };
}

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
});

it("has a preview speed picker beside Play/Pause", () => {
  const { engine } = renderViewer();

  const picker = screen.getByRole("combobox", { name: "Preview speed" });
  const pause = screen.getByRole("button", { name: "Play" });
  expect(pause.nextElementSibling).toBe(picker);
  expect(picker).toHaveTextContent("1x");
  fireEvent.change(picker, { target: { value: "4" } });
  expect(engine.setRate).toHaveBeenCalledWith(4);
  expect(screen.getByRole("combobox", { name: "Preview speed" })).toHaveTextContent("4x");
});

it("puts the preview full screen and follows Esc out", () => {
  const { container } = renderViewer();
  const root = container.firstElementChild as HTMLElement;
  root.requestFullscreen = vi.fn(() => Promise.resolve());
  document.exitFullscreen = vi.fn(() => Promise.resolve());

  const button = screen.getByRole("button", { name: "Full screen" });
  expect(button.parentElement!.lastElementChild).toBe(button);
  fireEvent.click(button);
  expect(root.requestFullscreen).toHaveBeenCalled();

  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: root });
  fireEvent(document, new Event("fullscreenchange"));
  fireEvent.click(screen.getByRole("button", { name: "Exit full screen" }));
  expect(document.exitFullscreen).toHaveBeenCalled();

  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
  fireEvent(document, new Event("fullscreenchange"));
  expect(screen.getByRole("button", { name: "Full screen" })).toBeInTheDocument();
});

it("lets the preview grow to fill its box, full screen included", () => {
  renderViewer();
  const canvas = screen.getByTestId("preview");
  expect(canvas.parentElement!.style.containerType).toBe("size");
  expect(canvas.className).toContain("w-[min(100cqw,calc(100cqh*var(--preview-ratio)))]");
  expect(canvas.style.getPropertyValue("--preview-ratio")).toBe("1.7778");
});
