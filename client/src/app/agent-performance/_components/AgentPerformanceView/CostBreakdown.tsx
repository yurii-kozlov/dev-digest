/* CostBreakdown — ring plus a full list; the list adds up to the total. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Donut } from "@devdigest/ui";
import type { AgentPerf } from "@devdigest/shared";
import { formatAmount } from "./helpers";
import { s } from "./styles";

const COLORS = ["var(--accent)", "var(--warn)", "var(--ok)", "var(--crit)", "#8b5cf6"];
const OTHER = "#8a8f98";
const MAX_SEGMENTS = 6;

export function CostBreakdown({
  title,
  segments,
  total,
  unnamed,
}: {
  title: string;
  segments: AgentPerf["cost_by_agent"];
  total: number;
  /** Text for segments without a label (deleted agents / unknown model). */
  unnamed: string;
}) {
  const t = useTranslations("agentPerformance");
  const shown = segments.length > MAX_SEGMENTS ? COLORS.length : segments.length;
  const colorOf = (i: number) => (i < shown ? (COLORS[i] ?? OTHER) : OTHER);
  const ring = segments.slice(0, shown).map((x, i) => ({ label: x.label ?? unnamed, value: x.value, color: colorOf(i) }));
  const rest = segments.slice(shown).reduce((n, x) => n + x.value, 0);
  if (rest > 0) ring.push({ label: t("cost.other"), value: rest, color: OTHER });

  return (
    <section style={s.card}>
      <h3 style={s.muted}>{title}</h3>
      <div style={s.costRow}>
        {total > 0 && (
          <div aria-hidden>
            <Donut segments={ring} legend={false} />
          </div>
        )}
        <ul style={s.list}>
          {segments.map((x, i) => (
            <li key={x.key ?? "none"} style={s.item}>
              <span style={s.dot(colorOf(i))} />
              <span style={s.itemName}>{x.label ?? unnamed}</span>
              <span className="mono tnum">{formatAmount(x.value, total)}</span>
              <span className="tnum" style={s.muted}>
                {total > 0 ? `${((x.value / total) * 100).toFixed(1)}%` : "—"}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
