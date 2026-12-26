/* AgentPerformanceView — all agents over one period. Reads stored runs only;
   nothing here starts a review or a model call. */
"use client";

import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { CircularScore, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { AgentPerf } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { KpiTile } from "@/components/kpi-tile";
import { PageContainer } from "@/components/page-shell";
import { useAgentPerformance } from "@/lib/hooks/agents";
import { toPercent } from "@/lib/format-stats";
import { AgentTable } from "./AgentTable";
import { CostBreakdown } from "./CostBreakdown";
import { CostOrigin } from "./CostOrigin";
import { PeriodPicker } from "./PeriodPicker";
import { emptyKind, formatAmount, MIN_DECIDED, parsePeriod, periodQuery } from "./helpers";
import { s } from "./styles";

export function AgentPerformanceView() {
  const t = useTranslations("agentPerformance");
  const router = useRouter();
  const pathname = usePathname();
  const { period, invalid } = parsePeriod(new URLSearchParams(useSearchParams().toString()));
  const { data, isError, refetch } = useAgentPerformance(periodQuery(period));

  // Error first: the query keeps old data after a failed refetch.
  let content: React.ReactNode;
  if (isError) content = <ErrorState body={t("loadError")} onRetry={() => refetch()} />;
  else if (!data) {
    content = (
      <div role="status" aria-label={t("loading")} style={s.stack}>
        <Skeleton height={120} />
        <Skeleton height={240} />
      </div>
    );
  } else content = <Figures perf={data} />;

  return (
    <AppShell crumb={[{ label: t("title") }]}>
      <PageContainer
        title={t("title")}
        subtitle={t("subtitle")}
        actions={<PeriodPicker period={period} onChange={(p) => router.replace(`${pathname}?${periodQuery(p)}`)} />}
      >
        <div style={s.stack}>
          {invalid && <div role="status" style={s.notice}>{t("period.invalidLink")}</div>}
          {content}
        </div>
      </PageContainer>
    </AppShell>
  );
}

function Figures({ perf }: { perf: AgentPerf }) {
  const t = useTranslations("agentPerformance");
  const empty = emptyKind(perf);
  if (empty) return <EmptyState icon="BarChart" title={t(`empty.${empty}Title`)} body={t(`empty.${empty}Body`)} />;

  const { summary } = perf;
  const decided = summary.accepted + summary.dismissed;
  const rate = toPercent(summary.avg_accept_rate);
  const top = summary.most_active_agent;
  const total = summary.total_cost_usd;

  return (
    <>
      <div style={s.kpis}>
        <KpiTile label={t("summary.totalRuns")} value={summary.runs} />
        <KpiTile
          label={t("summary.totalCost")}
          value={total === null ? "—" : formatAmount(total, total)}
          aside={<CostOrigin split={summary.cost_split} />}
          below={
            summary.cost_split.uncosted_runs > 0 && (
              <span style={s.muted}>{t("summary.uncosted", { count: summary.cost_split.uncosted_runs })}</span>
            )
          }
        />
        <KpiTile
          label={t("summary.acceptRate")}
          value={rate ?? "—"}
          unit={rate === null ? undefined : "%"}
          corner={rate === null ? undefined : <CircularScore score={rate} size={36} />}
          below={
            <span style={s.muted}>
              {decided === 0 ? t("accept.none") : t("accept.detail", { accepted: summary.accepted, decided })}
              {decided > 0 && decided < MIN_DECIDED && <span style={s.small}>{t("accept.small")}</span>}
            </span>
          }
        />
        <KpiTile
          label={t("summary.mostActive")}
          value={<span style={s.agentName}>{top?.agent_name ?? "—"}</span>}
          below={
            top && (
              <span style={s.muted}>
                {top.accept_rate === null
                  ? t("summary.runs", { count: top.runs })
                  : t("summary.runsAccept", { count: top.runs, rate: toPercent(top.accept_rate) ?? 0 })}
              </span>
            )
          }
        />
      </div>

      <AgentTable rows={perf.agents} />

      <h2 style={s.sectionTitle}>{t("cost.title")}</h2>
      {total === null ? (
        <div style={s.muted}>{t("cost.none")}</div>
      ) : (
        <>
          <div style={s.breakdown}>
            <CostBreakdown title={t("cost.byAgent")} segments={perf.cost_by_agent} total={total} unnamed={t("table.deleted")} />
            <CostBreakdown title={t("cost.byModel")} segments={perf.cost_by_model} total={total} unnamed={t("cost.unknownModel")} />
          </div>
          <p style={s.muted}>{t("origin.hint")}</p>
        </>
      )}
    </>
  );
}
