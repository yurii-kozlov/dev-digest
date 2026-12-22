/* The wait for a clone queued by "Refresh repo", with an upper limit. */
"use client";

import React from "react";

const CLONE_WAIT_MS = 180_000;

export function useCloneWait() {
  const [waiting, setWaiting] = React.useState(false);

  React.useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaiting(false), CLONE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  return { waiting, start: () => setWaiting(true), stop: () => setWaiting(false) };
}
