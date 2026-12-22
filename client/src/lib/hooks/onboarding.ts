/* hooks/onboarding.ts — the repo's onboarding tour: state read and generation. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type { OnboardingState } from "@devdigest/shared";

/** How often the state is re-read while a generation runs. */
const GENERATION_POLL_MS = 2000;
/** How often the state is re-read while a queued clone is awaited. */
const CLONE_POLL_MS = 3000;

export const onboardingKeys = {
  state: (repoId: string) => ["onboarding", repoId] as const,
};

export const isRepoNotCloned = (error: unknown) =>
  error instanceof ApiError && error.code === "repo_not_cloned";

export function useOnboarding(repoId: string, { awaitingClone = false } = {}) {
  return useQuery({
    queryKey: onboardingKeys.state(repoId),
    queryFn: () => api.get<OnboardingState>(`/repos/${repoId}/onboarding`),
    retry: false,
    refetchInterval: (query) => {
      // Cached "generating" is not worth following once the latest read found no clone.
      const running =
        query.state.data?.state === "generating" && !isRepoNotCloned(query.state.error);
      if (running) return GENERATION_POLL_MS;
      return awaitingClone ? CLONE_POLL_MS : false;
    },
  });
}

/** Drops the cached state and reads it again, so what shows next comes from a new read. */
export function useResetOnboarding(repoId: string) {
  const qc = useQueryClient();
  return () => void qc.resetQueries({ queryKey: onboardingKeys.state(repoId) });
}

export function useGenerateOnboarding(repoId: string) {
  const qc = useQueryClient();
  // `isPending` only updates on the next render; the ref also stops a same-tick second click.
  const inFlight = React.useRef(false);
  const mutation = useMutation({
    mutationFn: () => api.post<OnboardingState>(`/repos/${repoId}/onboarding/generate`),
    onSuccess: async (data) => {
      const queryKey = onboardingKeys.state(repoId);
      // A read still in flight could overwrite the 202 body with the older state.
      await qc.cancelQueries({ queryKey });
      qc.setQueryData(queryKey, data);
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const generate = () => {
    if (inFlight.current) return;
    inFlight.current = true;
    mutation.mutate();
  };

  return { generate, isPending: mutation.isPending, error: mutation.error, reset: mutation.reset };
}
