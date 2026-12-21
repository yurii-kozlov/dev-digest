/* OnboardingTourView — the Onboarding Tour page body for one repo: header, notices,
   "On this page" and the five sections. Server data stays in the query cache; only UI
   state (current/collapsed sections, feedback messages) lives here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useRefreshRepo } from "@/lib/hooks/core";
import { useGenerateOnboarding, useOnboarding } from "@/lib/hooks/onboarding";
import { SECTION_KINDS } from "../../_lib/constants";
import { useGenerationAnnouncement } from "../../_lib/useGenerationAnnouncement";
import { useReindexFollow } from "../../_lib/useReindexFollow";
import { useSectionNavigation } from "../../_lib/useSectionNavigation";
import { useUnfinishedGeneration } from "../../_lib/useUnfinishedGeneration";
import { TourHeader } from "../TourHeader";
import { TourNav } from "../TourNav";
import { TourNotices } from "../TourNotices";
import { TourSection } from "../TourSection";
import { s } from "./styles";

interface Feedback {
  text: string;
  /** Share and copy results are also shown; generation progress has its own panel. */
  visible: boolean;
}

export function OnboardingTourView({
  repoId,
  repoName,
  repoFullName,
}: {
  repoId: string;
  repoName: string;
  repoFullName: string | null;
}) {
  const t = useTranslations("onboarding");
  const query = useOnboarding(repoId);
  const generation = useGenerateOnboarding(repoId);
  const refreshRepo = useRefreshRepo();
  const [feedback, setFeedback] = React.useState<Feedback>({ text: "", visible: false });

  const data = query.data;
  const tour = data?.tour ?? null;
  const generating = data?.state === "generating";
  const busy = generating || generation.isPending;
  const unfinished = useUnfinishedGeneration(data);
  const reindex = useReindexFollow(
    repoId,
    tour?.generated_at ?? "",
    tour?.skeleton_reason === "index_unavailable",
  );
  const nav = useSectionNavigation(tour !== null);

  const announce = React.useCallback(
    (text: string) => setFeedback({ text, visible: false }),
    [],
  );
  useGenerationAnnouncement(data, unfinished, announce);

  const copy = async (text: string, confirmation: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ text: confirmation, visible: true });
    } catch {
      setFeedback({ text: t("clipboardDenied"), visible: true });
    }
  };

  const share = () => {
    const { origin, pathname } = window.location;
    void copy(`${origin}${pathname}#${nav.current}`, t("share.copied"));
  };

  const refresh = () =>
    refreshRepo.mutate(repoId, {
      onSuccess: () => {
        generation.reset();
        void query.refetch();
      },
    });

  const isNotCloned = (error: unknown) =>
    error instanceof ApiError && error.code === "repo_not_cloned";

  const refreshRepoButton = (
    <Button kind="secondary" icon="RefreshCw" loading={refreshRepo.isPending} onClick={refresh}>
      {t("refreshRepo")}
    </Button>
  );

  let body: React.ReactNode;
  if (query.isLoading) {
    body = (
      <div aria-busy="true" aria-label={t("loading")} style={s.skeletons}>
        <Skeleton height={90} />
        <Skeleton height={160} />
        <Skeleton height={120} />
      </div>
    );
  } else if (!data) {
    body = isNotCloned(query.error) ? (
      <div>
        <ErrorState title={t("error.notClonedTitle")} body={t("error.notClonedBody")} />
        <div style={s.centered}>{refreshRepoButton}</div>
      </div>
    ) : (
      <ErrorState
        title={t("error.loadTitle")}
        body={query.error?.message}
        onRetry={() => void query.refetch()}
      />
    );
  } else {
    body = (
      <>
        <TourNotices
          data={data}
          busy={busy}
          unfinished={unfinished}
          reindexPhase={reindex.phase}
          onReindex={() => void reindex.start()}
          onRegenerate={generation.generate}
        />
        {generation.error && (
          <div role="alert" style={s.startError}>
            <span>
              {isNotCloned(generation.error)
                ? t("error.notClonedTitle")
                : t("error.startFailed", { message: generation.error.message })}
            </span>
            {isNotCloned(generation.error) ? (
              refreshRepoButton
            ) : (
              <Button kind="secondary" icon="RefreshCw" onClick={generation.generate}>
                {t("retry")}
              </Button>
            )}
          </div>
        )}
        {generating && (
          <div aria-busy="true" style={s.progress}>
            <span>{t("generating")}</span>
            {!tour && <Skeleton height={140} />}
          </div>
        )}
        {data.state === "none" && !tour && (
          <EmptyState
            icon="Boxes"
            title={t("empty.title")}
            body={t("empty.body")}
            cta={t("empty.cta")}
            onCta={generation.generate}
            ctaLoading={generation.isPending}
          />
        )}
        {tour && (
          <div style={s.columns}>
            <TourNav current={nav.current} onSelect={(kind) => {
              window.history.replaceState(null, "", `#${kind}`);
              nav.select(kind);
            }} />
            <div style={s.sections}>
              {SECTION_KINDS.map((kind) => {
                const section = tour.sections.find((x) => x.kind === kind);
                return section ? (
                  <TourSection
                    key={kind}
                    kind={kind}
                    section={section}
                    repoFullName={repoFullName}
                    commitSha={tour.commit_sha}
                    expanded={!nav.collapsed.has(kind)}
                    onToggle={() => nav.toggle(kind)}
                    onCopyCommand={(command) => void copy(command, t("command.copied", { command }))}
                  />
                ) : null;
              })}
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div style={s.page}>
      <TourHeader
        repoName={repoName}
        tour={tour}
        busy={busy}
        onRegenerate={generation.generate}
        onShare={share}
      />
      <div role="status" aria-live="polite" style={feedback.visible ? s.feedback : s.srOnly}>
        {feedback.text}
      </div>
      {body}
    </div>
  );
}
