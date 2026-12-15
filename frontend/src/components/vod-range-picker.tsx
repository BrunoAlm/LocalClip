"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Scissors } from "lucide-react";

import { Slider } from "@/components/ui/slider";
import { formatClock, isStreamVodUrl, parseClock, rangeError, type VodRange } from "@/lib/vod-range";

type StreamInfo = { title: string | null; duration: number | null; thumbnail: string | null; is_clip: boolean };

type Props = {
  url: string;
  /** null = the whole VOD; valid = false while the typed period can't be downloaded. */
  onChange: (range: VodRange | null, valid: boolean) => void;
  disabled?: boolean;
};

/** Below the link: the VOD's length and the period of it to download. Only for Twitch/Kick VODs. */
export function VodRangePicker({ url, onChange, disabled }: Props) {
  const trimmed = url.trim();
  const isVod = isStreamVodUrl(trimmed);
  const [info, setInfo] = useState<StreamInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<VodRange>({ start: 0, end: 0 });
  const [startText, setStartText] = useState("");
  const [endText, setEndText] = useState("");
  const report = useRef(onChange);
  report.current = onChange;

  useEffect(() => {
    setInfo(null);
    setError(null);
    report.current(null, true);
    if (!isVod) return;
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/tasks/stream/info?url=${encodeURIComponent(trimmed)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof body?.detail === "string" ? body.detail : "Could not read this video");
        const duration = Math.ceil(Number(body.duration) || 0);
        setInfo(body);
        setRange({ start: 0, end: duration });
        setStartText(formatClock(0));
        setEndText(formatClock(duration));
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not read this video");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 400);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [trimmed, isVod]);

  if (!isVod) return null;

  const duration = Math.ceil(Number(info?.duration) || 0);

  const apply = (next: VodRange) => {
    setRange(next);
    const problem = rangeError(next, duration);
    if (problem) report.current(null, false);
    else report.current(next.start === 0 && next.end === duration ? null : next, true);
  };

  const typed = (which: "start" | "end", text: string) => {
    (which === "start" ? setStartText : setEndText)(text);
    const seconds = parseClock(text);
    if (seconds === null) {
      setRange((current) => ({ ...current, [which]: NaN }));
      report.current(null, false);
      return;
    }
    apply({ ...range, [which]: seconds });
  };

  const problem = Number.isNaN(range.start) || Number.isNaN(range.end) ? "Type a time like 1:02:34" : rangeError(range, duration);

  return (
    <div className="mx-3 mb-2 rounded-lg bg-muted/50 px-2.5 py-2 text-sm sm:mx-4">
      {loading && (
        <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading duration…</p>
      )}
      {!loading && error && <p className="text-destructive">{error}</p>}
      {!loading && info && duration > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            {info.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={info.thumbnail} alt="" className="h-9 w-16 shrink-0 rounded object-cover" />
            )}
            <span className="min-w-0 flex-1 truncate font-medium">{info.title || "Stream VOD"}</span>
            <span className="shrink-0 text-muted-foreground">{formatClock(duration)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Scissors className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              aria-label="Period start"
              value={startText}
              onChange={(e) => typed("start", e.target.value)}
              onBlur={() => !Number.isNaN(range.start) && setStartText(formatClock(range.start))}
              disabled={disabled}
              inputMode="numeric"
              className="h-8 w-24 rounded-md border bg-background px-2 text-center tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="text-muted-foreground">to</span>
            <input
              aria-label="Period end"
              value={endText}
              onChange={(e) => typed("end", e.target.value)}
              onBlur={() => !Number.isNaN(range.end) && setEndText(formatClock(range.end))}
              disabled={disabled}
              inputMode="numeric"
              className="h-8 w-24 rounded-md border bg-background px-2 text-center tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className={problem ? "text-destructive" : "text-muted-foreground"}>
              {problem ?? `${formatClock(range.end - range.start)} selected`}
            </span>
          </div>
          <Slider
            aria-label="Period handle"
            min={0}
            max={duration}
            step={1}
            minStepsBetweenThumbs={10}
            value={[Number.isNaN(range.start) ? 0 : range.start, Number.isNaN(range.end) ? duration : range.end]}
            onValueChange={([start, end]) => {
              setStartText(formatClock(start));
              setEndText(formatClock(end));
              apply({ start, end });
            }}
            disabled={disabled}
          />
        </div>
      )}
    </div>
  );
}
