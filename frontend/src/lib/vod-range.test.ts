import { describe, expect, it } from "vitest";

import { formatClock, isStreamVodUrl, parseClock, rangeError } from "./vod-range";

describe("parseClock", () => {
  it("reads h:mm:ss, m:ss and plain seconds", () => {
    expect(parseClock("1:02:34")).toBe(3754);
    expect(parseClock("2:42:06")).toBe(9726);
    expect(parseClock(" 5:07 ")).toBe(307);
    expect(parseClock("90")).toBe(90);
  });

  it("rejects what is not a time", () => {
    expect(parseClock("1:75")).toBeNull();
    expect(parseClock("abc")).toBeNull();
    expect(parseClock("")).toBeNull();
    expect(parseClock("1:2:3:4")).toBeNull();
  });
});

describe("formatClock", () => {
  it("shows hours only when there are any", () => {
    expect(formatClock(3754)).toBe("1:02:34");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(0)).toBe("0:00");
  });
});

describe("isStreamVodUrl", () => {
  it("is true only for Twitch and Kick VODs", () => {
    expect(isStreamVodUrl("https://kick.com/c/videos/01a275e2-ab58-7964-a202-5473389c3d50")).toBe(true);
    expect(isStreamVodUrl("https://www.twitch.tv/videos/42")).toBe(true);
    expect(isStreamVodUrl("https://twitch.tv/somestreamer/video/123?t=1h")).toBe(true);
    expect(isStreamVodUrl("https://clips.twitch.tv/Abc")).toBe(false);
    expect(isStreamVodUrl("https://kick.com/c/clips/clip_01ABC")).toBe(false);
    expect(isStreamVodUrl("https://youtu.be/abcdefghijk")).toBe(false);
  });
});

describe("rangeError", () => {
  it("explains a period that cannot be downloaded", () => {
    expect(rangeError({ start: 100, end: 50 }, 600)).toBe("End must be after start");
    expect(rangeError({ start: 0, end: 5 }, 600)).toBe("Pick at least 10 seconds");
    expect(rangeError({ start: 0, end: 700 }, 600)).toBe("Past the end of the video");
    expect(rangeError({ start: 3754, end: 9726 }, 22360)).toBeNull();
  });
});

describe("rangeError with an unreadable time", () => {
  it("never accepts NaN", () => {
    expect(rangeError({ start: NaN, end: 600 }, 22360)).toBe("Type a time like 1:02:34");
    expect(rangeError({ start: 0, end: NaN }, 22360)).toBe("Type a time like 1:02:34");
  });
});
