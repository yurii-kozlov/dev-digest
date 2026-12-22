import React from "react";
import { SLOW_AFTER_MS } from "./constants";

/** True once the wait that began at `startedAt` (ms since epoch, null = not waiting) is long. */
export function useSlowWait(startedAt: number | null): boolean {
  const [slowSince, setSlowSince] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (startedAt == null) return;
    const left = Math.max(0, startedAt + SLOW_AFTER_MS - Date.now());
    const timer = setTimeout(() => setSlowSince(startedAt), left);
    return () => clearTimeout(timer);
  }, [startedAt]);
  return startedAt != null && slowSince === startedAt;
}
