"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type Version = { sha: string; short: string; date: string };
type Status = {
  current: Version | null;
  latest: Version | null;
  behind: number;
  changes: string[];
  busy: boolean;
  updating: boolean;
  supported: boolean;
  error: string | null;
};

const CHECK_EVERY = 10 * 60_000; // the fork, while LocalClip is open
const WAIT_EVERY = 60_000; // while an update waits for running jobs
const POLL_EVERY = 5_000; // while LocalClip restarts
const GIVE_UP_AFTER = 15 * 60_000;

async function getStatus(refresh: boolean): Promise<Status> {
  const response = await fetch(`/api/update${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`update status ${response.status}`);
  return response.json();
}

/**
 * Bottom of the sidebar: the version this PC runs. When the fork has a newer one and nothing is running,
 * LocalClip updates by itself: the backend restarts everything and this page reloads once it is back.
 */
export function UpdateStatus({ compact = false, onReload = () => window.location.reload() }: {
  compact?: boolean;
  onReload?: () => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [phase, setPhase] = useState<"idle" | "updating" | "failed">("idle");
  const [target, setTarget] = useState<Version | null>(null);
  // The version before the update: any other one once LocalClip is back means it worked (the fork may have moved on).
  const [from, setFrom] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const started = useRef(false);

  const load = useCallback(async (refresh: boolean) => {
    setChecking(true);
    try {
      setStatus(await getStatus(refresh));
    } catch {
      // Offline or the backend is restarting: keep showing what we had.
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    const timer = setInterval(() => void load(true), CHECK_EVERY);
    return () => clearInterval(timer);
  }, [load]);

  const waiting = Boolean(status?.supported && status.behind > 0 && status.latest && status.busy);
  useEffect(() => {
    if (!waiting || phase !== "idle") return;
    const timer = setInterval(() => void load(false), WAIT_EVERY);
    return () => clearInterval(timer);
  }, [waiting, phase, load]);

  // Update by itself: once per page, when the fork is ahead and nothing is running (or follow one already running).
  useEffect(() => {
    if (!status || phase !== "idle" || started.current) return;
    if (status.updating && status.latest) {
      started.current = true;
      setFrom(status.current?.sha ?? null);
      setTarget(status.latest);
      setPhase("updating");
      return;
    }
    if (!status.supported || !status.latest || status.behind < 1 || status.busy) return;
    started.current = true;
    const latest = status.latest,
      before = status.current?.sha ?? null;
    void fetch("/api/update", { method: "POST" })
      .then((response) => {
        if (!response.ok) throw new Error(`update ${response.status}`);
        setFrom(before);
        setTarget(latest);
        setPhase("updating");
      })
      .catch(() => {
        started.current = false; // refused (a job just started): the next check tries again
      });
  }, [status, phase]);

  // While LocalClip restarts: wait until it answers again, then reload on the new version.
  useEffect(() => {
    if (phase !== "updating" || !target) return;
    const since = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - since > GIVE_UP_AFTER) {
        setPhase("failed");
        return;
      }
      try {
        const now = await getStatus(false);
        if (now.current && (now.current.sha === target.sha || now.current.sha !== from)) onReload();
        else if (!now.updating) {
          setStatus(now);
          setPhase("failed");
        }
      } catch {
        // Still restarting.
      }
    }, POLL_EVERY);
    return () => clearInterval(timer);
  }, [phase, target, from, onReload]);

  if (!status?.current) return null;
  const version = `Version ${status.current.short} · ${status.current.date}`;
  const note =
    phase === "failed"
      ? "Update failed. See .localclip/update.log"
      : waiting
        ? `Update ${status.latest!.short} waits for running jobs`
        : status.error;

  return (
    <>
      {phase === "updating" && target && (
        <div role="status" className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-background/95 text-center backdrop-blur">
          <Loader2 className="size-8 animate-spin text-brand" aria-hidden />
          <p className="text-lg font-semibold">Updating LocalClip to {target.short}…</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            LocalClip restarts and rebuilds itself. This takes a minute or two, and the page reloads by itself.
          </p>
        </div>
      )}
      {compact ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label={version} onClick={() => void load(true)} className="mt-auto mb-4 text-muted-foreground/70 hover:text-foreground">
              <RefreshCw className={cn("size-4", checking && "animate-spin")} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">{note ? `${version}. ${note}` : version}</TooltipContent>
        </Tooltip>
      ) : (
        <div className="mt-auto w-full px-2.5 pb-4 text-[11px] leading-relaxed text-muted-foreground/70">
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate tabular-nums" title={status.current.sha}>{version}</span>
            <button type="button" aria-label="Check for updates" title="Check for updates" disabled={checking}
              onClick={() => void load(true)} className="rounded p-0.5 hover:bg-sidebar-accent hover:text-foreground disabled:opacity-60">
              <RefreshCw className={cn("size-3", checking && "animate-spin")} />
            </button>
          </div>
          {note && <p className={cn(phase === "failed" && "text-destructive")}>{note}</p>}
        </div>
      )}
    </>
  );
}
