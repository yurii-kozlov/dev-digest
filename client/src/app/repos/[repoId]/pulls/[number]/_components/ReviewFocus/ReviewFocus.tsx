/* ReviewFocus — the brief's ordered "read these first" list; each item opens its
   line in Files changed. Paths and reasons are model output, rendered as plain text. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import type { ReviewFocusItem } from "@devdigest/shared";
import { s } from "./styles";

export function ReviewFocus({
  items,
  fileHref,
}: {
  /** null while the first brief is being generated. */
  items: ReviewFocusItem[] | null;
  fileHref: (file: string, line: number) => string;
}) {
  const t = useTranslations("brief");
  return (
    <section style={s.card} aria-label={t("reviewFocus")}>
      <div style={s.header}>
        <Icon.ListChecks size={14} aria-hidden />
        <h2 style={s.title}>{t("reviewFocus")}</h2>
        {items && (
          <Badge color="var(--accent-text)" bg="var(--accent-bg)">
            {items.length}
          </Badge>
        )}
      </div>
      {items === null ? (
        <div style={s.skeletonStack} aria-busy="true">
          <Skeleton width="85%" height={18} />
          <Skeleton width="65%" height={18} />
        </div>
      ) : items.length === 0 ? (
        <div style={s.muted}>{t("noFocus")}</div>
      ) : (
        <ol style={s.list}>
          {items.map((item) => (
            <li key={`${item.file}:${item.line}`} style={s.item}>
              <span style={s.marker} aria-hidden>
                ▸
              </span>
              <div style={s.text}>
                <Link href={fileHref(item.file, item.line)} scroll={false} className="mono" style={s.link}>
                  {item.file}:{item.line}
                </Link>
                <span style={s.reason}> — {item.reason}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
