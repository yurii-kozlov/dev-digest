"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format-duration";

/** Live "elapsed since" label for an in-flight run, ticking every second. */
export function useElapsed(startedAt: string | null) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setInterval(() => setNow(Date.now()), 1000);
  });

  if (!startedAt) return "—";
  return formatDuration(now - new Date(startedAt).getTime());
}
