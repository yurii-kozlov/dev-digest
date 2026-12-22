/* hooks/smart-diff.ts — React Query hook for the PR's role-grouped smart diff.
   Import directly, not via hooks/index. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SmartDiffResponse } from "@devdigest/shared";

export const smartDiffKeys = {
  /** Prefix of every Smart Diff query of a PR, for invalidation. */
  all: (prId: string | null | undefined) => ["smart-diff", prId] as const,
  /** Includes the latest review id so a new review refetches the finding lines. */
  detail: (prId: string | null | undefined, reviewId?: string | null) =>
    [...smartDiffKeys.all(prId), reviewId ?? null] as const,
};

/** PR files grouped by role, with the line numbers of the latest review's findings. */
export function useSmartDiff(prId: string | null | undefined, latestReviewId?: string | null) {
  return useQuery({
    queryKey: smartDiffKeys.detail(prId, latestReviewId),
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });
}
