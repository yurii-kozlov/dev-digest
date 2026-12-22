/* SpecsRead — the "Specs read" value: attached project docs in prompt order,
   with tokens when included or a status text when skipped. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import { s } from "../../../../styles";
import { toSpecsReadRows } from "./helpers";

export function SpecsRead({
  specsDetail,
  specsRead,
}: {
  specsDetail: RunTrace["prompt_assembly"]["specs_detail"];
  specsRead: string[];
}) {
  const t = useTranslations("runs");
  const rows = toSpecsReadRows(specsDetail, specsRead);
  if (rows.length === 0) return <span style={s.specsNone}>{t("trace.config.none")}</span>;
  return (
    <ul style={s.specsList}>
      {rows.map((r, i) => (
        <li key={`${r.path}-${i}`} style={s.specsItem}>
          <span className="mono" style={s.spec}>
            {r.path}
          </span>
          {r.tokens != null && (
            <span style={s.specsMeta}>{t("trace.config.specTokens", { count: r.tokens })}</span>
          )}
          {r.skipped != null && (
            <span style={s.specsMeta}>{t(`trace.config.specStatus.${r.skipped}`)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
