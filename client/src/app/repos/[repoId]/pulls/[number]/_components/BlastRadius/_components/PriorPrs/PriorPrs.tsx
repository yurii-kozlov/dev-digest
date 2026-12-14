"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { usePrHistory } from "@/lib/hooks/pr-history";
import { githubPrUrl } from "@/lib/github-urls";
import { relativeTime } from "../../../../../helpers";
import { s } from "./styles";

interface PriorPrsProps {
  prId: string | null;
  repoFullName: string | null;
}

/** "Prior PRs touching these files": merged PRs from GitHub that changed the same files. Collapsed by default. */
export function PriorPrs({ prId, repoFullName }: PriorPrsProps) {
  const t = useTranslations("blast.prior");
  const query = usePrHistory(prId);
  const [open, setOpen] = React.useState(false);
  const history = query.data?.history ?? [];

  let body: React.ReactNode;
  if (query.isLoading) body = <div style={s.muted}>{t("loading")}</div>;
  else if (query.isError || !query.data)
    body = (
      <div role="alert" style={s.muted}>
        {t("error")}{" "}
        <Button kind="ghost" size="sm" onClick={() => query.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  else if (!query.data.github_connected) body = <div style={s.muted}>{t("notConnected")}</div>;
  else if (history.length === 0) body = <div style={s.muted}>{t("empty")}</div>;
  else
    body = (
      <ul style={s.list}>
        {history.map((h) => (
          <li key={h.pr_number} style={s.item}>
            <div style={s.titleRow}>
              {repoFullName ? (
                <a
                  href={githubPrUrl(repoFullName, h.pr_number)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mono"
                  style={s.number}
                >
                  #{h.pr_number}
                </a>
              ) : (
                <span className="mono" style={s.number}>
                  #{h.pr_number}
                </span>
              )}
              <span style={s.title}>{h.title}</span>
            </div>
            <div style={s.meta}>
              {t("meta", { author: h.author, ago: relativeTime(h.merged_at), count: h.files_overlap.length })}
            </div>
            <div className="mono" style={s.files}>
              {h.files_overlap.join(" · ")}
            </div>
          </li>
        ))}
      </ul>
    );

  return (
    <div style={s.wrap}>
      <div style={s.box}>
        <button type="button" style={s.header} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Icon.History size={15} style={s.icon} aria-hidden />
          {t("title")}
          {query.data?.github_connected && <span style={s.count}>{history.length}</span>}
          <Icon.ChevronDown size={15} style={s.chevron(open)} aria-hidden />
        </button>
        {open && <div style={s.body}>{body}</div>}
      </div>
    </div>
  );
}
