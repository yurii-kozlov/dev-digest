/* A generation that ends with neither a new tour nor a new failure did not finish. */
"use client";

import React from "react";
import type { OnboardingState } from "@devdigest/shared";

export function useUnfinishedGeneration(data: OnboardingState | undefined): boolean {
  const [seenRunning, setSeenRunning] = React.useState<string | null>(null);
  const stamp = data
    ? `${data.tour?.generated_at ?? ""}|${data.last_failure?.failed_at ?? ""}`
    : null;
  // Adjusting state during render: remember what was stored while it was generating.
  if (data?.state === "generating" && seenRunning !== stamp) setSeenRunning(stamp);
  return !!data && data.state !== "generating" && seenRunning !== null && seenRunning === stamp;
}
