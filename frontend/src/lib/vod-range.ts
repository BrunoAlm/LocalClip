/** A period of a Twitch/Kick VOD, in whole seconds from the start of the stream. */
export type VodRange = { start: number; end: number };

export const MIN_RANGE_SECONDS = 10;

// Mirrors backend/src/twitch.py: VODs only (clips are imported whole).
const TWITCH_VOD = /^https?:\/\/(?:www\.|m\.)?twitch\.tv\/(?:[^/]+\/)?videos?\/\d+/i;
const KICK_VOD = /^https?:\/\/(?:www\.)?kick\.com\/[\w-]+\/videos\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/i;

export function isStreamVodUrl(url: string): boolean {
  const trimmed = url.trim();
  return TWITCH_VOD.test(trimmed) || KICK_VOD.test(trimmed);
}

/** "1:02:34", "5:07" or "90" in seconds; null when it isn't a time. */
export function parseClock(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some((part) => !/^\d+$/.test(part))) return null;
  const numbers = parts.map(Number);
  if (numbers.slice(1).some((n) => n >= 60)) return null;
  return numbers.reduce((total, n) => total * 60 + n, 0);
}

export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function rangeError(range: VodRange, duration: number): string | null {
  if (!Number.isFinite(range.start) || !Number.isFinite(range.end)) return "Type a time like 1:02:34";
  if (range.end <= range.start) return "End must be after start";
  if (range.end - range.start < MIN_RANGE_SECONDS) return "Pick at least 10 seconds";
  if (range.end > Math.ceil(duration)) return "Past the end of the video";
  return null;
}
