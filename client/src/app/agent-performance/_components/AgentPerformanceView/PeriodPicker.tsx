/* PeriodPicker — 1 day / 30 days / custom UTC range. Nothing is requested until a valid Apply. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { isValidRange, utcToday, type Period } from "./helpers";
import { s } from "./styles";

export function PeriodPicker({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const t = useTranslations("agentPerformance");
  const [open, setOpen] = React.useState(period.kind === "custom");
  const [from, setFrom] = React.useState(period.kind === "custom" ? period.from : "");
  const [to, setTo] = React.useState(period.kind === "custom" ? period.to : "");
  const [error, setError] = React.useState(false);

  const preset = (kind: "day" | "month") => {
    setOpen(false);
    setError(false);
    onChange({ kind });
  };
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = isValidRange(from, to);
    setError(!ok);
    if (ok) onChange({ kind: "custom", from, to });
  };

  return (
    <div role="group" aria-label={t("period.label")} style={s.picker}>
      {(["day", "month"] as const).map((kind) => {
        const on = !open && period.kind === kind;
        return (
          <Button key={kind} kind={on ? "primary" : "secondary"} aria-pressed={on} onClick={() => preset(kind)}>
            {t(`period.${kind}`)}
          </Button>
        );
      })}
      <Button kind={open ? "primary" : "secondary"} icon="Calendar" aria-pressed={open} onClick={() => setOpen(true)}>
        {t("period.custom")}
      </Button>
      {open && (
        <form onSubmit={apply} noValidate style={s.picker}>
          <label style={s.dateLabel}>
            {t("period.from")}
            <input type="date" max={utcToday()} value={from} onChange={(e) => setFrom(e.target.value)} aria-invalid={error} style={s.date} />
          </label>
          <label style={s.dateLabel}>
            {t("period.to")}
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={error} style={s.date} />
          </label>
          <Button type="submit">{t("period.apply")}</Button>
        </form>
      )}
      {error && (
        <div role="alert" style={s.notice}>
          {t("period.invalid")}
        </div>
      )}
    </div>
  );
}
