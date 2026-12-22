/* OnboardingTourView — the Onboarding Tour page body for one repo: header, notices,
   "On this page" and the five sections. Server data stays in the query cache; only UI
   state (current/collapsed sections, feedback messages) lives here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useRefreshRepo } from "@/lib/hooks/core";
import {
  isRepoNotCloned,
  useGenerateOnboarding,
  useOnboarding,
  useResetOnboarding,
} from "@/lib/hooks/onboarding";
import { SECTION_KINDS } from "../../_lib/constants";
import { useCloneWait } from "../../_lib/useCloneWait";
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
  const cloneWait = useCloneWait();
  const query = useOnboarding(repoId, { awaitingClone: cloneWait.waiting });
  const generation = useGenerateOnboarding(repoId);
  const resetOnboarding = useResetOnboarding(repoId);
  const refreshRepo = useRefreshRepo();
  const [feedback, setFeedback] = React.useState<Feedback>({ text: "", visible: false });

  // Without a clone the cached state is out of date: show none of it.
  const data = isRepoNotCloned(query.error) ? undefined : query.data;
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
        // The request only queues the clone, so keep reading until the API has it.
        cloneWait.start();
        resetOnboarding();
      },
    });

  // A re-read without data clears the error while in flight: that is not an answer yet.
  const answered = !!data || (!!query.error && !isRepoNotCloned(query.error));
  if (cloneWait.waiting && answered) cloneWait.stop();
  const cloning = cloneWait.waiting && !answered;
  const shownFeedback = cloning ? { text: t("cloning"), visible: true } : feedback;

  const refreshRepoButton = (
    <Button
      kind="secondary"
      icon="RefreshCw"
      loading={refreshRepo.isPending || cloning}
      onClick={refresh}
    >
      {t("refreshRepo")}
    </Button>
  );

  const notCloned = (
    <div>
      <ErrorState title={t("error.notClonedTitle")} body={t("error.notClonedBody")} />
      <div style={s.centered}>{refreshRepoButton}</div>
    </div>
  );

  let body: React.ReactNode;
  if (cloning) {
    // Stays put across the re-reads instead of flashing the loading skeletons.
    body = notCloned;
  } else if (query.isLoading) {
    body = (
      <div aria-busy="true" aria-label={t("loading")} style={s.skeletons}>
        <Skeleton height={90} />
        <Skeleton height={160} />
        <Skeleton height={120} />
      </div>
    );
  } else if (!data) {
    body = isRepoNotCloned(query.error) ? (
      notCloned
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
              {isRepoNotCloned(generation.error)
                ? t("error.notClonedTitle")
                : t("error.startFailed", { message: generation.error.message })}
            </span>
            {isRepoNotCloned(generation.error) ? (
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
      <div role="status" aria-live="polite" style={shownFeedback.visible ? s.feedback : s.srOnly}>
        {shownFeedback.text}
      </div>
      {body}
    </div>
  );
}
