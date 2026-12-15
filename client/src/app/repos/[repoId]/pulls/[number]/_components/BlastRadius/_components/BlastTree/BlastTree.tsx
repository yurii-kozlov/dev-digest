"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { ChangedSymbol, DownstreamImpact } from "@devdigest/shared";
import { callerHref } from "../../helpers";
import { s } from "./styles";

interface BlastTreeProps {
  downstream: DownstreamImpact[];
  /** Changed symbols with no callers, listed under one collapsed row. */
  withoutCallers?: ChangedSymbol[];
  repoFullName: string | null;
  headSha: string;
}

/** One collapsible row per changed symbol; the first is open by default. */
export function BlastTree({ downstream, withoutCallers = [], repoFullName, headSha }: BlastTreeProps) {
  const t = useTranslations("blast");
  const [quietOpen, setQuietOpen] = React.useState(false);
  const QuietChevron = quietOpen ? Icon.ChevronDown : Icon.ChevronRight;
  const [open, setOpen] = React.useState<Set<string>>(() => new Set(downstream[0] ? [downstream[0].symbol] : []));

  const toggle = (symbol: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(symbol)) next.add(symbol);
      return next;
    });

  return (
    <div style={s.list}>
      {downstream.map((d) => {
        const isOpen = open.has(d.symbol);
        const Chevron = isOpen ? Icon.ChevronDown : Icon.ChevronRight;
        return (
          <div key={d.symbol}>
            <button type="button" style={s.rowBtn} aria-expanded={isOpen} onClick={() => toggle(d.symbol)}>
              <Chevron size={14} style={s.chevron} aria-hidden />
              <Icon.Code size={14} style={s.codeIcon} aria-hidden />
              <span className="mono" style={s.symbol}>
                {d.symbol}()
              </span>
              <span style={s.count}>{t("callerCount", { count: d.callers.length })}</span>
            </button>
            {isOpen && (
              <div style={s.detail}>
                <ul className="mono" style={s.callers}>
                  {d.callers.map((c) => {
                    const href = callerHref(repoFullName, headSha, c);
                    const label = `${c.file}:${c.line}`;
                    return (
                      <li key={`${c.file}:${c.line}:${c.name}`} style={s.caller}>
                        <span style={s.arrow} aria-hidden>
                          ↳
                        </span>
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer" style={s.link}>
                            {label}
                          </a>
                        ) : (
                          <span title={t("noLink")}>{label}</span>
                        )}
                        <span style={s.callerName}>{c.name}</span>
                      </li>
                    );
                  })}
                </ul>
                {d.endpoints_affected.length > 0 && (
                  <div role="group" aria-label={t("endpointsLabel")} style={s.chips}>
                    {d.endpoints_affected.map((e) => (
                      <span key={e} className="mono" style={s.chip("endpoint")}>
                        <Icon.Globe size={13} aria-hidden />
                        {e}
                      </span>
                    ))}
                  </div>
                )}
                {d.crons_affected.length > 0 && (
                  <div role="group" aria-label={t("cronsLabel")} style={s.chips}>
                    {d.crons_affected.map((c) => (
                      <span key={c} className="mono" style={s.chip("cron")}>
                        <Icon.Clock size={13} aria-hidden />
                        {c}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {withoutCallers.length > 0 && (
        <div>
          <button
            type="button"
            style={{ ...s.rowBtn, ...s.quietRow }}
            aria-expanded={quietOpen}
            onClick={() => setQuietOpen((v) => !v)}
          >
            <QuietChevron size={14} style={s.chevron} aria-hidden />
            <span>{t("withoutCallers", { count: withoutCallers.length })}</span>
          </button>
          {quietOpen && (
            <ul className="mono" style={{ ...s.callers, ...s.quietList }}>
              {withoutCallers.map((cs) => (
                <li key={`${cs.file}:${cs.name}`} style={s.caller}>
                  <span style={s.quietName}>{cs.name}</span>
                  <span style={s.callerName}>
                    {cs.kind} · {cs.file}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
