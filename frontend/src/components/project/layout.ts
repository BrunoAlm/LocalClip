/** How tall the video editor's timeline is: dragged by its top edge, kept between visits. */
export const TIMELINE_MIN = 208;
export const PREVIEW_MIN = 160;
export const TIMELINE_KEY = "localclip-timeline-height";
/** The editor's header above the preview. */
const HEADER = 48;

export function clampTimelineHeight(height: number, windowHeight: number): number {
  const max = windowHeight - PREVIEW_MIN - HEADER;
  return Math.round(Math.max(TIMELINE_MIN, Math.min(height, max)));
}

export function defaultTimelineHeight(windowHeight: number): number {
  return clampTimelineHeight(Math.round(windowHeight * 0.38), windowHeight);
}

export function initialTimelineHeight(saved: string | null, windowHeight: number): number {
  const height = saved ? Number(saved) : NaN;
  return Number.isFinite(height) ? clampTimelineHeight(height, windowHeight) : defaultTimelineHeight(windowHeight);
}
