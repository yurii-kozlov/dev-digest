/* PrBriefCard — the PR Brief block on Overview (M5): the brief's summary, what it
   was based on, its cost, and the one control that generates or refreshes it.
   The latest review is shown in a separate row and labelled as the review's. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { RunCostBadge } from "@/components/run-cost-badge";
import { ApiError } from "@/lib/api";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";
import { usePrReviews } from "@/lib/hooks/reviews";
import { countBlockers, latestReviewOfKindReview } from "../../_lib/reviews";
import { VerdictBanner } from "../VerdictBanner";
import { BriefInputs } from "./_components/BriefInputs";
import { API_KEYS_HREF } from "./constants";
import { s } from "./styles";
import { useSlowWait } from "./useSlowWait";

export function PrBriefCard({ prId, listHeadSha }: { prId: string | null; listHeadSha?: string | null }) {
  const t = useTranslations("brief");
  const query = usePrBrief(prId, listHeadSha);
  const generation = useGenerateBrief(prId);
  const { data: reviews } = usePrReviews(prId);
  const slow = useSlowWait(generation.startedAt);
  const buttonRef = React.useRef<HTMLButtonElement>(null);

  const brief = query.data?.brief ?? null;
  const pending = generation.isPending;
  const review = latestReviewOfKindReview(reviews);
  // Until a read succeeded it is unknown whether there is a brief to refresh.
  const showButton = query.data !== undefined || pending;

  // The alert goes away with the retry, so focus moves to the button that stays.
  const retryGeneration = () => {
    buttonRef.current?.focus();
    generation.generate();
  };
  const retryLoad = () => {
    buttonRef.current?.focus();
    void query.refetch();
  };

  const failure = generation.error
    ? { error: generation.error, title: t("generateFailed"), retry: retryGeneration }
    : query.isError
      ? { error: query.error, title: t("loadFailed"), retry: retryLoad }
      : null;

  return (
    <section style={s.section} aria-label={t("title")}>
      <SectionLabel icon="FileText">{t("title")}</SectionLabel>
      <div style={s.card}>
        <div style={s.top}>
          <div style={s.main}>
            <div role="status" style={pending ? s.muted : s.visuallyHidden}>
              {pending ? (
                <>
                  <span>{t("generating")}</span> {slow && <span>{t("slow")}</span>}
                </>
              ) : generation.isSuccess ? (
                t("ready")
              ) : null}
            </div>

            {failure && (
              <div role="alert" style={s.alert}>
                <span>
                  {failure.title} {failure.error.message}
                </span>
                {failure.error instanceof ApiError && failure.error.code === "config_error" ? (
                  <Link href={API_KEYS_HREF} style={s.settingsLink}>
                    {t("settings")}
                  </Link>
                ) : (
                  <Button kind="ghost" size="sm" style={s.button} onClick={failure.retry}>
                    {t("retry")}
                  </Button>
                )}
              </div>
            )}

            {brief ? (
              <p style={s.summary}>{brief.summary}</p>
            ) : query.isLoading || pending ? (
              <div style={s.skeletonStack} aria-busy="true">
                <Skeleton width="100%" height={18} />
                <Skeleton width="70%" height={18} />
              </div>
            ) : (
              query.data && <p style={s.muted}>{t("emptyHint")}</p>
            )}
          </div>

          <div style={s.side}>
            {/* Not the vendor Button: focus needs its ref, and it must never be `disabled`. */}
            {showButton && (
              <button
                type="button"
                ref={buttonRef}
                style={s.mainButton(!brief, pending)}
                aria-disabled={pending}
                aria-label={brief ? t("refresh") : undefined}
                title={brief ? t("refresh") : undefined}
                onClick={generation.generate}
              >
                {brief || pending ? (
                  <Icon.RefreshCw size={15} style={pending ? s.spin : undefined} aria-hidden />
                ) : (
                  <Icon.Sparkles size={15} aria-hidden />
                )}
                {brief ? null : t("generate")}
              </button>
            )}
            {brief?.stale && (
              <Badge icon="AlertTriangle" color="var(--warn)" bg="transparent" style={s.outdated}>
                {t("outdated")}
              </Badge>
            )}
            {brief && (
              <div style={s.cost}>
                <span>{t("cost")}</span>
                <RunCostBadge
                  variant="full"
                  costUsd={brief.cost_usd}
                  tokensIn={brief.tokens_in}
                  tokensOut={brief.tokens_out}
                />
                <span className="mono">
                  {brief.provider}/{brief.model}
                </span>
              </div>
            )}
          </div>
        </div>

        {brief && <BriefInputs inputs={brief.inputs} />}

        {review?.verdict && (
          <div style={s.review}>
            <div style={s.reviewLabel}>{t("latestReview")}</div>
            <VerdictBanner
              verdict={review.verdict}
              summary={null}
              score={review.score}
              findingsCount={review.findings.length}
              blockers={countBlockers(review.findings)}
              agentName={review.agent_name}
            />
          </div>
        )}
      </div>
    </section>
  );
}
