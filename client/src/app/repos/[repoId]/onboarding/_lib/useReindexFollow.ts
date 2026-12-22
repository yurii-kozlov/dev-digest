/* "Re-index", then watch the index state until it advances or the wait runs out. */
"use client";

import React from "react";
import { useRepoIntelStatus, useResyncRepoIntel, type RepoIntelState } from "@/lib/hooks/repo-intel";

export const REINDEX_WAIT_MS = 130_000;

export type ReindexPhase = "idle" | "running" | "done" | "unconfirmed";

const stampOf = (s: RepoIntelState) => `${s.lastIndexedSha}|${s.updatedAt}`;

interface Follow {
  /** The tour the re-index was asked from; a newer tour ends the follow-up. */
  tour: string;
  baseline: string | null;
  timedOut: boolean;
}

export function useReindexFollow(repoId: string, tourStamp: string, enabled: boolean) {
  const [follow, setFollow] = React.useState<Follow | null>(null);
  const starting = React.useRef(false);
  const resync = useResyncRepoIntel(repoId);
  const active = follow?.tour === tourStamp ? follow : null;

  const [poll, setPoll] = React.useState(false);
  const status = useRepoIntelStatus(enabled ? repoId : null, poll);

  const advanced =
    !!active?.baseline && !!status.data && stampOf(status.data) !== active.baseline;
  let phase: ReindexPhase = "idle";
  if (active) {
    if (advanced) phase = "done";
    else if (active.timedOut || resync.isError) phase = "unconfirmed";
    else phase = "running";
  }
  if (poll !== (phase === "running")) setPoll(phase === "running");

  const waiting = phase === "running";
  React.useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(
      () => setFollow((f) => (f ? { ...f, timedOut: true } : f)),
      REINDEX_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [waiting]);

  const start = async () => {
    if (starting.current || phase === "running") return;
    starting.current = true;
    // Read the state before asking, so a fast re-index is not missed.
    const { data } = await status.refetch();
    setFollow({ tour: tourStamp, baseline: data ? stampOf(data) : null, timedOut: false });
    resync.mutate(undefined);
    starting.current = false;
  };

  return { phase, start };
}
