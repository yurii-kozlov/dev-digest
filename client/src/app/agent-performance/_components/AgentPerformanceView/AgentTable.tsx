/* AgentTable — one sortable row per agent. Sorting only reorders loaded data. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { AgentPerfRow } from "@devdigest/shared";
import { formatCostUsd } from "@/lib/format-cost";
import { formatDurationSeconds, toPercent } from "@/lib/format-stats";
import { relativeTime } from "@/lib/relative-time";
import { CostOrigin } from "./CostOrigin";
import { MIN_DECIDED, sortRows, type SortDir, type SortKey } from "./helpers";
import { s } from "./styles";

const COLUMNS: SortKey[] = ["agent", "runs", "avgCost", "avgDuration", "accept", "lastRun"];

export function AgentTable({ rows }: { rows: AgentPerfRow[] }) {
  const t = useTranslations("agentPerformance");
  const [sort, setSort] = React.useState<{ key: SortKey; dir: SortDir }>({ key: "accept", dir: "desc" });

  const toggle = (key: SortKey) =>
    setSort((cur) =>
      cur.key === key
        ? { key, dir: cur.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "agent" ? "asc" : "desc" },
    );

  return (
    <div style={s.tableWrap}>
      <table style={s.table}>
        <thead>
          <tr>
            {COLUMNS.map((key) => {
              const on = sort.key === key;
              return (
                <th
                  key={key}
                  scope="col"
                  style={s.th}
                  aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button type="button" style={s.sort} onClick={() => toggle(key)}>
                    {t(`table.${key}`)} {on && <span aria-hidden>{sort.dir === "asc" ? "↑" : "↓"}</span>}
                  </button>
                </th>
              );
            })}
            <th scope="col" style={s.th} aria-label={t("table.view")} />
          </tr>
        </thead>
        <tbody>
          {sortRows(rows, sort.key, sort.dir).map((r) => {
            const name = r.agent_name ?? t("table.deleted");
            const decided = r.accepted + r.dismissed;
            const rate = toPercent(r.accept_rate);
            return (
              <tr key={r.agent_id ?? "deleted"} style={s.tr}>
                <td style={s.name} title={name}>{name}</td>
                <td style={s.td}>
                  <span className="tnum">{r.runs}</span>
                  {r.runs === 0 && <div style={s.muted}>{t("table.noRuns")}</div>}
                </td>
                <td style={s.td}>
                  <span className="mono">{formatCostUsd(r.avg_cost_usd)}</span> <CostOrigin split={r.cost_split} />
                </td>
                <td style={s.td}>
                  {formatDurationSeconds(r.avg_latency_ms)}
                  {r.avg_latency_ms !== null && "s"}
                </td>
                <td style={s.td}>
                  {rate === null ? "—" : `${rate}%`}
                  {decided > 0 && decided < MIN_DECIDED && <span style={s.small}>{t("accept.small")}</span>}
                  {decided > 0 && <div style={s.muted}>{t("accept.detail", { accepted: r.accepted, decided })}</div>}
                </td>
                <td style={s.td} title={r.last_run_at ? new Date(r.last_run_at).toLocaleString() : undefined}>
                  {r.last_run_at ? relativeTime(r.last_run_at) : t("table.never")}
                </td>
                <td style={s.td}>
                  {r.agent_id && (
                    <Link
                      href={`/agents/${r.agent_id}?tab=stats`}
                      aria-label={t("table.viewAgent", { name })}
                      title={t("table.viewAgent", { name })}
                      style={s.link}
                    >
                      {t("table.view")}
                    </Link>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
