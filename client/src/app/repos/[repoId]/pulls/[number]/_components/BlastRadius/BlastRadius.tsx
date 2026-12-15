/* BlastRadius — what a PR can break (M4): changed symbols, their callers, and the
   endpoints / cron jobs reached, from the repo index. Sits next to Intent on the
   Overview tab. The tree is shown inline; Graph opens the full map in a modal. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks/blast";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { VIEWS } from "./constants";
import { blastStats, symbolsWithoutCallers } from "./helpers";
import { BlastGraph } from "./_components/BlastGraph";
import { BlastGraphModal } from "./_components/BlastGraphModal";
import { BlastTree } from "./_components/BlastTree";
import { PriorPrs } from "./_components/PriorPrs";
import { s } from "./styles";

interface BlastRadiusProps {
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
  headSha: string;
}

export function BlastRadius({ prId, repoId, repoFullName, headSha }: BlastRadiusProps) {
  const t = useTranslations("blast");
  const query = useBlastRadius(prId);
  const resync = useResyncRepoIntel(repoId);
  const [graphOpen, setGraphOpen] = React.useState(false);
  const data = query.data;

  let body: React.ReactNode;
  if (query.isLoading) {
    body = (
      <div style={s.skeletonStack} aria-busy="true" aria-label={t("loading")}>
        <Skeleton width="70%" height={18} />
        <Skeleton width="100%" height={72} />
      </div>
    );
  } else if (query.isError || !data) {
    body = (
      <div role="alert" style={s.muted}>
        {t("error")}{" "}
        <Button kind="ghost" size="sm" onClick={() => query.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  } else {
    const stats = blastStats(data);
    const statItems = [
      { key: "symbols", icon: "Code", value: stats.symbols },
      { key: "callers", icon: "CornerDownRight", value: stats.callers },
      { key: "endpoints", icon: "Globe", value: stats.endpoints },
      { key: "crons", icon: "Clock", value: stats.crons },
    ] as const;
    body = (
      <>
        <div style={s.statRow}>
          {statItems.map(({ key, icon, value }) => {
            const I = Icon[icon];
            return (
              <span key={key} style={s.stat}>
                <I size={14} aria-hidden />
                <strong style={s.statNum}>{value}</strong>
                {t(`stat.${key}`)}
              </span>
            );
          })}
        </div>

        {data.degraded && (
          <div style={s.degraded}>
            <Badge icon="AlertTriangle" color="var(--warn)" bg="var(--warn-bg)">
              {t("degraded.badge")}
            </Badge>
            <span>{t(`degraded.${data.reason ?? "no_data"}`)}</span>
            <Button
              kind="ghost"
              size="sm"
              icon="RefreshCw"
              loading={resync.isPending}
              disabled={resync.isPending}
              onClick={() => resync.mutate()}
            >
              {t("resync")}
            </Button>
            {resync.isSuccess && <span aria-live="polite">{t("resyncStarted")}</span>}
          </div>
        )}

        {data.changed_symbols.length === 0 ? (
          <div style={s.muted}>{t("empty")}</div>
        ) : data.downstream.length === 0 ? (
          <div style={s.muted}>{t("noDownstream", { count: data.changed_symbols.length })}</div>
        ) : (
          <BlastTree
            downstream={data.downstream}
            withoutCallers={symbolsWithoutCallers(data)}
            repoFullName={repoFullName}
            headSha={headSha}
          />
        )}
      </>
    );
  }

  const showToggle = !!data && data.downstream.length > 0 && !query.isError;

  return (
    <section style={s.card} aria-label={t("title")}>
      <SectionLabel
        icon="Zap"
        right={
          showToggle ? (
            <div role="group" aria-label={t("toggle")} style={s.toggle}>
              {VIEWS.map((v) => {
                const pressed = v === "graph" ? graphOpen : !graphOpen;
                return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={pressed}
                  aria-haspopup={v === "graph" ? "dialog" : undefined}
                  style={s.toggleBtn(pressed)}
                  onClick={() => setGraphOpen(v === "graph")}
                >
                  {t(`view.${v}`)}
                </button>
                );
              })}
            </div>
          ) : undefined
        }
      >
        {t("title")}
      </SectionLabel>
      <div aria-live="polite">{body}</div>
      <PriorPrs prId={prId} repoFullName={repoFullName} />
      {graphOpen && data && (
        <BlastGraphModal onClose={() => setGraphOpen(false)}>
          <BlastGraph
            downstream={data.downstream}
            changedSymbols={data.changed_symbols}
            repoFullName={repoFullName}
            headSha={headSha}
          />
        </BlastGraphModal>
      )}
    </section>
  );
}
