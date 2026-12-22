/* Files named by the tour, linked to GitHub at the tour's commit. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { OnboardingItem } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

export function FileList({
  items,
  variant,
  repoFullName,
  commitSha,
}: {
  items: OnboardingItem[];
  /** `open`: rows with an "Open" action · `numbered`: ordered path · `plain`: linked paths. */
  variant: "open" | "numbered" | "plain";
  repoFullName: string | null;
  commitSha: string;
}) {
  const t = useTranslations("onboarding.file");
  const List = variant === "numbered" ? "ol" : "ul";

  return (
    <List style={s.list}>
      {items.map((item, i) => {
        const href =
          item.path && repoFullName && commitSha
            ? githubBlobUrl(repoFullName, commitSha, item.path)
            : null;
        const link = { href: href ?? undefined, target: "_blank", rel: "noopener noreferrer" };
        return (
          <li key={`${i}:${item.path}`} style={variant === "open" ? s.row : s.entry}>
            {variant === "numbered" && (
              <span aria-hidden="true" style={s.number}>
                {i + 1}
              </span>
            )}
            {variant === "open" && <Icon.File size={14} aria-hidden="true" />}
            <div style={s.content}>
              {item.path &&
                (href && variant !== "open" ? (
                  <a {...link} className="mono" style={s.pathLink}>
                    {item.path}
                  </a>
                ) : (
                  <span className="mono" style={s.path}>
                    {item.path}
                  </span>
                ))}
              {item.text && <div style={s.reason}>{item.text}</div>}
            </div>
            {href && variant === "open" && (
              <a {...link} aria-label={t("openLabel", { path: item.path ?? "" })} style={s.open}>
                {t("open")}
              </a>
            )}
          </li>
        );
      })}
    </List>
  );
}
