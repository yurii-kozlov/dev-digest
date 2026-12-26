/* CostOrigin — says whether a cost is estimated, billed, mixed or of unknown origin. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentPerfRow } from "@devdigest/shared";
import { costOrigin } from "./helpers";
import { s } from "./styles";

export function CostOrigin({ split }: { split: AgentPerfRow["cost_split"] }) {
  const t = useTranslations("agentPerformance");
  const origin = costOrigin(split);
  if (!origin) return null;
  return (
    <span style={s.badge} title={t("origin.hint")}>
      {t(`origin.${origin}`)}
    </span>
  );
}
