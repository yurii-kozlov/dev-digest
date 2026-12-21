/* Page title, what the tour is based on, Regenerate and Share link. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { OnboardingTour } from "@devdigest/shared";
import { formatCostUsd } from "@/lib/format-cost";
import { relativeTime } from "@/lib/relative-time";
import { s } from "./styles";

export function TourHeader({
  repoName,
  tour,
  busy,
  onRegenerate,
  onShare,
}: {
  repoName: string;
  tour: OnboardingTour | null;
  busy: boolean;
  onRegenerate: () => void;
  onShare: () => void;
}) {
  const t = useTranslations("onboarding.header");

  let meta: string | null = null;
  if (tour) {
    const { files_indexed: indexed, files_total: total, partial } = tour.index;
    const ago = relativeTime(tour.generated_at);
    meta = [
      partial ? t("partialIndex", { indexed, total }) : t("fullIndex", { count: indexed }),
      ago === "now" ? t("refreshedNow") : t("refreshed", { ago }),
    ].join(" · ");
  }

  return (
    <header style={s.header}>
      <div style={{ minWidth: 0 }}>
        <h1 style={s.title}>
          {t("title")} <span className="mono" style={s.repo}>{repoName}</span>
        </h1>
        {meta && <p style={s.meta}>{meta}</p>}
        {tour?.source === "ai" && (
          <p style={s.meta}>
            {t("run", { model: tour.model ?? "—", cost: formatCostUsd(tour.cost_usd) })}
          </p>
        )}
      </div>
      {tour && (
        <div style={s.actions}>
          <Button kind="secondary" icon="RefreshCw" loading={busy} onClick={onRegenerate}>
            {t("regenerate")}
          </Button>
          <Button kind="secondary" icon="Link" onClick={onShare}>
            {t("share")}
          </Button>
        </div>
      )}
    </header>
  );
}
