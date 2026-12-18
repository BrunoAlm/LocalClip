"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Storage = { path: string; size_bytes: number; free_bytes: number; moving: boolean; busy: boolean; phase?: string; progress?: number | null; failed?: boolean; target?: string | null };

const POLL_EVERY = 5_000; // while LocalClip stops, moves the files and starts again
const GIVE_UP_AFTER = 6 * 60 * 60_000; // a big copy to a slow drive

const gb = (bytes: number) => `${(bytes / 2 ** 30).toFixed(1)} GB`;

async function readError(response: Response) {
  const body = await response.json().catch(() => ({}));
  return typeof body?.detail === "string" ? body.detail : "Could not move the files";
}

/** Settings > Storage: where VODs, clips and projects are kept, and moving them all to another folder. */
export function StorageSettings({ onReload = () => window.location.reload() }: { onReload?: () => void }) {
  const [info, setInfo] = useState<Storage | null>(null);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [moving, setMoving] = useState<{ to: string; from: string } | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/storage", { cache: "no-store" });
    if (!response.ok) throw new Error(`storage ${response.status}`);
    const next: Storage = await response.json();
    setInfo(next);
    if (next.moving && next.target) setMoving((current) => current ?? { to: next.target!, from: next.path });
    return next;
  }, []);

  useEffect(() => {
    load().catch(() => setError("Storage status is temporarily unavailable. Retrying…"));
  }, [load]);

  // LocalClip is down while it moves: wait until it answers again, then reload (or say the move didn't happen).
  useEffect(() => {
    if (!moving) return;
    const since = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - since > GIVE_UP_AFTER) {
        setMoving(null);
        setError("The move is taking longer than expected. LocalClip will keep checking. See .localclip/move.log");
        return;
      }
      try {
        const now = await load();
        if (now.moving) return;
        if (now.failed) { setMoving(null); setError("The move stopped before finishing. Your original folder is still selected. See .localclip/move.log"); return; }
        if (now.path !== moving.from) onReload();
        else {
          setMoving(null);
          setError("Could not move the files: they are still in the old folder. See .localclip/move.log");
        }
      } catch {
        // Still moving.
      }
    }, POLL_EVERY);
    return () => clearInterval(timer);
  }, [moving, load, onReload]);

  const choose = async () => {
    setWorking(true);
    setChoosing(true);
    setError(null);
    try {
      const response = await fetch("/api/storage/choose", { method: "POST" });
      const body = await response.json().catch(() => ({}));
      if (body?.path) setTarget(body.path);
    } finally {
      setChoosing(false);
      setWorking(false);
    }
  };

  const move = async () => {
    if (!info) return;
    setWorking(true);
    setError(null);
    try {
      const response = await fetch("/api/storage/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: target.trim() }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      setMoving({ to: target.trim(), from: info.path });
    } finally {
      setWorking(false);
    }
  };

  if (!info) {
    return error ? <p className="text-sm text-destructive">{error}</p> : <Loader2 className="size-4 animate-spin text-muted-foreground" />;
  }
  const busyNote = info.busy ? "Clips are being processed. Wait for them to finish before moving storage." : null;

  return (
    <div className="space-y-3 text-sm">
      {moving && (
        <div role="status" className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-background/95 px-6 text-center backdrop-blur">
          {info.progress == null && info.phase !== "restarting" ? <Loader2 className="size-8 animate-spin text-brand" aria-hidden /> : null}
          <p className="text-lg font-semibold">Moving your files to {moving.to}…</p>
          <p className="max-w-md text-sm text-muted-foreground">
            LocalClip stops, moves {gb(info.size_bytes)} and starts again. To another drive this can take several
            minutes. The page reloads by itself.
          </p>
          {info.progress != null && info.phase !== "restarting" && <div className="w-full max-w-md space-y-1"><progress className="h-2 w-full accent-orange-500" max={100} value={info.progress} aria-label="Move progress" /><p className="text-xs text-muted-foreground">{info.progress}%</p></div>}
        </div>
      )}
      <div>
        <p className="font-mono text-xs break-all">{info.path}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {gb(info.size_bytes)} used · {gb(info.free_bytes)} free on this drive
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="New folder"
          placeholder="D:\LocalClip"
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          disabled={working || Boolean(moving)}
          className="font-mono text-xs"
        />
        <Button type="button" variant="outline" onClick={() => void choose()} disabled={working || Boolean(moving)}>
          <FolderOpen className="size-4" />Choose folder…
        </Button>
        <Button type="button" onClick={() => void move()} disabled={!target.trim() || working || info.busy || Boolean(moving)}>
          {working ? <Loader2 className="size-4 animate-spin" /> : null}Move here
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Moves every VOD, clip, project and cache there. LocalClip restarts to do it. Pick an empty or new folder.
      </p>
      {choosing && (
        <p role="status" className="text-xs text-muted-foreground">
          A Windows folder window opened on top of your other windows. Pick a folder there, or cancel it.
        </p>
      )}
      {(error || busyNote) && <p className={`text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>{error ?? busyNote}</p>}
    </div>
  );
}
