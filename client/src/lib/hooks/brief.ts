/* hooks/brief.ts — the PR Brief (M5): read the stored brief and generate a new one.
   Import directly, not via hooks/index. */
"use client";

import React from "react";
import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api } from "../api";
import { blastKeys } from "./blast";
import { intentKeys } from "./intent";
import { smartDiffKeys } from "./smart-diff";
import type { PrBriefRecord, PrBriefResponse } from "@devdigest/shared";

export const briefKeys = {
  detail: (prId: string | null | undefined) => ["pr-brief", prId] as const,
  generate: (prId: string | null | undefined) => ["pr-brief-generate", prId] as const,
};

/** The PR's head commit last seen in the PR list, per cache. It outlives the
 *  Overview tab, so a commit that arrived while it was closed is noticed too. */
const seenHeads = new WeakMap<QueryClient, Map<string, string>>();

/**
 * The PR's stored brief (`brief: null` until one is generated). Never generates.
 * It is read again when `listHeadSha` changes, because `stale` is computed by the server.
 */
export function usePrBrief(prId: string | null | undefined, listHeadSha?: string | null) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: briefKeys.detail(prId),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });

  React.useEffect(() => {
    if (!prId || !listHeadSha) return;
    const heads = seenHeads.get(qc) ?? new Map<string, string>();
    seenHeads.set(qc, heads);
    const seen = heads.get(prId);
    heads.set(prId, listHeadSha);
    if (seen && seen !== listHeadSha) void qc.invalidateQueries({ queryKey: briefKeys.detail(prId) });
  }, [qc, prId, listHeadSha]);

  return query;
}

/**
 * Generate or regenerate the brief. The state comes from the mutation cache, so it
 * survives leaving the Overview tab; a trigger during a running generation is ignored.
 */
export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  const mutationKey = briefKeys.generate(prId);

  // The id travels as the variable, so a result is always written to the PR it was asked for.
  const mutation = useMutation({
    mutationKey,
    mutationFn: (id: string) => api.post<PrBriefRecord>(`/pulls/${id}/brief`),
    onSuccess: async (brief, id) => {
      const queryKey = briefKeys.detail(id);
      // A read still in flight could overwrite the new brief with the older one.
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<PrBriefResponse>(queryKey, { brief });
      // The generation refreshed the PR, so what was read from it may be older.
      void qc.invalidateQueries({ queryKey: ["pull", id] });
      void qc.invalidateQueries({ queryKey: intentKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: blastKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: smartDiffKeys.all(id) });
    },
  });

  const states = useMutationState({
    filters: { mutationKey, exact: true },
    select: (m) => m.state,
  });
  const last = states[states.length - 1];

  const generate = () => {
    if (!prId || qc.isMutating({ mutationKey, exact: true }) > 0) return;
    mutation.mutate(prId);
  };

  return {
    generate,
    isPending: last?.status === "pending",
    isSuccess: last?.status === "success",
    error: last?.status === "error" ? last.error : null,
    /** When the running generation started (ms since epoch), else null. */
    startedAt: last?.status === "pending" ? last.submittedAt : null,
  };
}
