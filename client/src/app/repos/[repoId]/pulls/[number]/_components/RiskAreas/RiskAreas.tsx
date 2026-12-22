/* RiskAreas — the brief's risks, shown inside the Intent card: title, severity,
   files that open in Files changed, and an explanation behind a chevron.
   All of it is model output and is rendered as plain text. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import { riskIcon } from "../../_lib/risk-icon";
import { s } from "./styles";

export function RiskAreas({ risks, fileHref }: { risks: Risk[]; fileHref: (file: string) => string }) {
  const t = useTranslations("brief");
  return (
    <>
      <hr style={s.divider} />
      <SectionLabel icon="AlertTriangle">{t("riskAreas")}</SectionLabel>
      {risks.length === 0 ? (
        <div style={s.muted}>{t("noRisks")}</div>
      ) : (
        <ul style={s.list} aria-label={t("riskAreas")}>
          {risks.map((risk, i) => (
            <RiskItem key={i} risk={risk} fileHref={fileHref} />
          ))}
        </ul>
      )}
    </>
  );
}

function RiskItem({ risk, fileHref }: { risk: Risk; fileHref: (file: string) => string }) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  const explanationId = React.useId();
  const { name, color } = riskIcon(`${risk.kind} ${risk.title}`);
  const I = Icon[name];
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;

  return (
    <li style={s.item}>
      <div style={s.row}>
        <div style={s.content}>
          <div style={s.titleRow}>
            <I size={15} style={{ color, flexShrink: 0 }} aria-hidden />
            <span style={s.title}>{risk.title}</span>
            <span style={s.severity}>{t(`severity.${risk.severity}`)}</span>
          </div>
          {risk.file_refs.map((file) => (
            <Link key={file} href={fileHref(file)} scroll={false} className="mono" style={s.file}>
              {file}
            </Link>
          ))}
        </div>
        <button
          type="button"
          style={s.chevron}
          aria-expanded={open}
          aria-controls={explanationId}
          aria-label={t("showExplanation", { title: risk.title })}
          onClick={() => setOpen((v) => !v)}
        >
          <Chevron size={15} aria-hidden />
        </button>
      </div>
      <p id={explanationId} style={s.explanation} hidden={!open}>
        {open ? risk.explanation : null}
      </p>
    </li>
  );
}
