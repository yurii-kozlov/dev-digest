/* hooks/intent.ts — React Query hooks for the PR intent (M3): read the stored
   intent of a PR and (re)classify it. Import directly, not via hooks/index. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { notify } from "../toast";
import type { PrIntent, PrIntentResponse } from "@devdigest/shared";

export const intentKeys = {
  detail: (prId: string | null | undefined) => ["pr-intent", prId] as const,
};

/** The PR's stored intent (`intent: null` until one is derived). `stale` is computed by the server. */
export function usePrIntent(prId: string | null | undefined) {
  return useQuery({
    queryKey: intentKeys.detail(prId),
    queryFn: () => api.get<PrIntentResponse>(`/pulls/${prId}/intent`),
    enabled: !!prId,
  });
}

/** Classify or re-classify now; the fresh intent replaces the cached one. */
export function useClassifyIntent(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntent>(`/pulls/${prId}/intent/classify`),
    onSuccess: (intent) => qc.setQueryData<PrIntentResponse>(intentKeys.detail(prId), { intent }),
    onError: (err) => notify.error(err instanceof Error ? err.message : "Intent classification failed"),
  });
}
