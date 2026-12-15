/* hooks/pr-history.ts — React Query hook for merged PRs that touched the same
   files (from GitHub). Import directly, not via hooks/index. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { PrHistoryResponse } from "@devdigest/shared";

export const prHistoryKeys = {
  detail: (prId: string | null | undefined) => ["pr-history", prId] as const,
};

/** Prior PRs of a PR. Cached for 10 minutes: each fetch costs ~35 GitHub API calls. */
export function usePrHistory(prId: string | null | undefined) {
  return useQuery({
    queryKey: prHistoryKeys.detail(prId),
    queryFn: () => api.get<PrHistoryResponse>(`/pulls/${prId}/history`),
    enabled: !!prId,
    staleTime: 10 * 60_000,
  });
}
