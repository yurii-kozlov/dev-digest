/* What is missing or stale about the tour; several notices can show together. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { OnboardingState, OnboardingTour } from "@devdigest/shared";
import type { ReindexPhase } from "../../_lib/useReindexFollow";
import { s } from "./styles";

function Notice({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role="note" style={s.notice}>
      <div style={s.text}>{children}</div>
      {action}
    </div>
  );
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

export function TourNotices({
  data,
  busy,
  unfinished,
  reindexPhase,
  onReindex,
  onRegenerate,
}: {
  data: OnboardingState;
  busy: boolean;
  unfinished: boolean;
  reindexPhase: ReindexPhase;
  onReindex: () => void;
  onRegenerate: () => void;
}) {
  const t = useTranslations("onboarding");
  const { tour, last_failure: failure, outdated } = data;

  const action = (label: string, onClick: () => void, loading = busy) => (
    <Button kind="secondary" size="sm" icon="RefreshCw" loading={loading} onClick={onClick}>
      {label}
    </Button>
  );

  const skeletonAction = (reason: NonNullable<OnboardingTour["skeleton_reason"]>) => {
    switch (reason) {
      case "index_unavailable":
        return action(t("notices.reindex"), onReindex, reindexPhase === "running");
      case "llm_not_configured":
        return (
          <Link href="/settings/api-keys" style={s.link}>
            {t("notices.settings")}
          </Link>
        );
      case "no_supported_files":
        return null;
      default:
        return action(t("header.regenerate"), onRegenerate);
    }
  };

  return (
    <>
      {tour?.source === "skeleton" && tour.skeleton_reason && (
        <Notice action={skeletonAction(tour.skeleton_reason)}>
          {t("notices.skeleton", { reason: t(`reasons.${tour.skeleton_reason}`) })}
          {reindexPhase !== "idle" && <div>{t(`reindex.${reindexPhase}`)}</div>}
        </Notice>
      )}
      {tour && failure && (
        <Notice action={action(t("retry"), onRegenerate)}>
          {t("notices.regenerationFailed", { date: formatDate(tour.generated_at) })}
          <div>{t(`reasons.${failure.reason}`)}</div>
        </Notice>
      )}
      {tour && outdated && (
        <Notice action={action(t("header.regenerate"), onRegenerate)}>{t("notices.outdated")}</Notice>
      )}
      {unfinished && <Notice action={action(t("retry"), onRegenerate)}>{t("notices.unfinished")}</Notice>}
    </>
  );
}
