/* hooks/blast.ts — React Query hook for the PR's blast radius (changed symbols,
   callers, endpoints, crons). Import directly, not via hooks/index. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadiusResponse } from "@devdigest/shared";

export const blastKeys = {
  detail: (prId: string | null | undefined) => ["blast", prId] as const,
};

/** Blast radius of a PR, served from the repo index (no LLM). */
export function useBlastRadius(prId: string | null | undefined) {
  return useQuery({
    queryKey: blastKeys.detail(prId),
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}
