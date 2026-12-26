/* StatsTab — how a skill is used: runs whose prompt included it, their cost,
   speed and accept rate, the agents behind them, the findings mix and latest runs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { BarRow, CircularScore, Donut, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { KpiTile } from "@/components/kpi-tile";
import { RunHistory } from "@/components/run-history";
import { formatCostUsd } from "@/lib/format-cost";
import { compactTokens, formatDurationSeconds, toPercent } from "@/lib/format-stats";
import { useSkillStats } from "@/lib/hooks/skills";
import { s } from "./styles";

/** Fewer decided findings than this = small sample. */
const MIN_DECIDED = 10;
const SEVERITIES = [
  ["CRITICAL", "critical", "var(--crit)"],
  ["WARNING", "warning", "var(--warn)"],
  ["SUGGESTION", "suggestion", "var(--accent)"],
] as const;
const CATEGORY_COLOR: Record<string, string> = {
  security: "var(--crit)",
  bug: "var(--warn)",
  perf: "#8b5cf6",
  style: "var(--accent)",
  test: "var(--ok)",
};

export function StatsTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const { data: st, isError, refetch } = useSkillStats(skill.id);

  // Error first: the query keeps old data after a failed refetch.
  if (isError) return <ErrorState body={t("stats.loadError")} onRetry={() => refetch()} />;
  if (!st) {
    return (
      <div role="status" aria-label={t("stats.loading")} style={s.wrap}>
        <Skeleton height={110} />
        <Skeleton height={220} />
      </div>
    );
  }
  if (st.runs === 0 && st.recent_runs.length === 0) {
    return <EmptyState icon="BarChart" title={t("stats.empty.title")} body={t("stats.empty.body")} />;
  }

  const rate = toPercent(st.accept_rate);
  const decided = st.accepted + st.dismissed;
  const share = toPercent(st.share);

  return (
    <div style={s.wrap}>
      <p style={s.muted}>{t("stats.hint")}</p>
      <div style={s.kpis}>
        <KpiTile
          label={t("stats.kpi.runs", { days: st.window_days })}
          value={st.runs}
          below={share !== null && <span style={s.muted}>{t("stats.kpi.share", { percent: share })}</span>}
        />
        <KpiTile
          label={t("stats.kpi.acceptRate")}
          value={rate ?? "—"}
          unit={rate === null ? undefined : "%"}
          corner={rate === null ? undefined : <CircularScore score={rate} size={36} />}
          below={
            <span style={s.muted}>
              {t("stats.kpi.acceptDetail", { accepted: st.accepted, decided, pending: st.pending })}
              {decided > 0 && decided < MIN_DECIDED && <span style={s.small}>{t("stats.kpi.small")}</span>}
            </span>
          }
        />
        <KpiTile label={t("stats.kpi.avgCost")} value={formatCostUsd(st.avg_cost_usd)} />
        <KpiTile
          label={t("stats.kpi.avgDuration")}
          value={formatDurationSeconds(st.avg_latency_ms)}
          unit={st.avg_latency_ms === null ? undefined : "s"}
        />
        <KpiTile
          label={t("stats.kpi.tokens")}
          value={compactTokens(st.avg_prompt_tokens === null ? null : Math.round(st.avg_prompt_tokens))}
          below={<span style={s.muted}>{t("stats.kpi.tokensHint")}</span>}
        />
      </div>

      <section style={s.card}>
        <h3 style={s.title}>
          <Icon.Cpu size={13} />
          {t("stats.agents.title")}
        </h3>
        {st.agents.length === 0 && <div style={s.muted}>{t("stats.agents.empty")}</div>}
        {st.agents.map((a) => (
          <BarRow
            key={a.agent_id ?? "deleted"}
            label={a.agent_name ?? t("stats.agents.deleted")}
            value={a.share}
            max={1}
            suffix={t("stats.agents.value", { runs: a.runs, percent: Math.round(a.share * 100) })}
          />
        ))}
        {st.agents.length > 0 && <div style={s.muted}>{t("stats.agents.hint")}</div>}
      </section>

      <div style={s.twoCol}>
        <section style={s.card}>
          <h3 style={s.title}>
            <Icon.BarChart size={13} />
            {t("stats.severity.title")}
          </h3>
          {st.findings_total === 0 ? (
            <div style={s.muted}>{t("stats.noFindings")}</div>
          ) : (
            SEVERITIES.map(([key, label, color]) => (
              <BarRow
                key={key}
                label={t(`stats.severity.${label}`)}
                value={st.findings_by_severity[key]}
                max={st.findings_total}
                color={color}
                suffix={String(st.findings_by_severity[key])}
              />
            ))
          )}
        </section>
        <section style={s.card}>
          <h3 style={s.title}>
            <Icon.Tag size={13} />
            {t("stats.category.title")}
          </h3>
          {st.findings_total === 0 ? (
            <div style={s.muted}>{t("stats.noFindings")}</div>
          ) : (
            <Donut
              valuePrefix=""
              decimals={0}
              segments={st.findings_by_category.map((c) => ({
                label: c.category,
                value: c.count,
                color: CATEGORY_COLOR[c.category] ?? "var(--text-muted)",
              }))}
            />
          )}
        </section>
      </div>

      <section>
        <h3 style={s.title}>
          <Icon.History size={13} />
          {t("stats.history")}
        </h3>
        <RunHistory runs={st.recent_runs} />
      </section>
    </div>
  );
}
