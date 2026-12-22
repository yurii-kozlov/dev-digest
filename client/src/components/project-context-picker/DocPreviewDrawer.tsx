/* DocPreviewDrawer — read-only preview of one project document: a meta strip
   (type, tokens, "Used by", Attached toggle) above the rendered markdown. The document text is untrusted: it only goes through Markdown. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Drawer, ErrorState, Icon, Markdown, Skeleton, Toggle } from "@devdigest/ui";
import { useProjectDoc } from "../../lib/hooks/project-context";
import { formatTokens } from "./helpers";
import { s } from "./styles";

export function DocPreviewDrawer({
  repoId,
  path,
  attached,
  onToggle,
  onClose,
}: {
  repoId: string;
  path: string;
  attached: boolean;
  onToggle: (on: boolean) => void;
  onClose: () => void;
}) {
  const t = useTranslations("agents");
  const { data: doc, isLoading, isError, refetch } = useProjectDoc(repoId, path);
  return (
    <Drawer
      width={720}
      title={<span className="mono">{path}</span>}
      onClose={onClose}
    >
      {isLoading && <Skeleton height={200} />}
      {isError && <ErrorState body={t("context.previewError")} onRetry={() => refetch()} />}
      {doc && (
        <>
          <div style={s.meta}>
            <span style={s.typeChip}>{t(`context.type.${doc.type}`)}</span>
            <span>{t("context.tokens", { count: formatTokens(doc.tokens) })}</span>
            <span style={s.metaItem}>
              <Icon.Cpu size={14} aria-hidden="true" />
              {t("context.usedBy", { count: doc.used_by_agents })}
            </span>
            {/* The wrapping label gives the switch its accessible name. */}
            <label style={s.toggleRow}>
              <Toggle on={attached} onChange={onToggle} />
              <span>{t("context.attached")}</span>
            </label>
          </div>
          {/* Prose styles: `.dd-prose` in app/globals.css. */}
          <div className="dd-prose dd-prose--compact" style={s.body}>
            <Markdown>{doc.content}</Markdown>
          </div>
        </>
      )}
    </Drawer>
  );
}
