/* BriefInputs — the facts a brief was made without, each with its reason in plain words. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BriefInput } from "@devdigest/shared";
import { s } from "./styles";

export function BriefInputs({ inputs }: { inputs: BriefInput[] }) {
  const t = useTranslations("brief.inputs");
  const lacking = inputs.flatMap((i) => (i.status === "included" ? [] : [{ ...i, status: i.status }]));
  if (lacking.length === 0) return null;

  return (
    <div style={s.wrap}>
      <div style={s.title}>{t("title")}</div>
      <ul style={s.list} aria-label={t("title")}>
        {lacking.map((i) => (
          <li key={i.input}>
            <span style={s.name}>{t(`name.${i.input}`)}</span> ({t(`status.${i.status}`)})
            {i.reason && <>: {t(`reason.${i.reason}`)}</>}
            {i.omitted_refs.length > 0 && (
              <div>
                {t("omitted")}
                <ul style={s.refs}>
                  {i.omitted_refs.map((ref) => (
                    <li key={ref} className="mono">
                      {ref}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
