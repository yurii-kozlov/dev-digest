/* RoleGroup — one role section of the smart diff: header (chevron, colour
   square, label, description, files-with-findings, file count) and, when open,
   the group's files in a DiffViewer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile } from "@devdigest/shared";
import {
  DiffViewer,
  type DiffCommentApi,
  type DiffFindingApi,
  type DiffViewTarget,
} from "@/components/diff-viewer";
import { ROLE_META, type SmartRole } from "../../constants";
import { s } from "./styles";

export function RoleGroup({
  role,
  files,
  findingFiles,
  commenting,
  findings,
  target,
}: {
  role: SmartRole;
  files: PrFile[];
  findingFiles: number;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  target?: DiffViewTarget;
}) {
  const t = useTranslations("prReview");
  const meta = ROLE_META[role];
  const [open, setOpen] = React.useState(() => meta.defaultOpen || files.some((f) => f.path === target?.path));

  return (
    <div style={s.wrap}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={s.header}>
        <Icon.ChevronRight size={13} style={s.chevron(open)} />
        <span aria-hidden style={s.square(meta.color)} />
        <span style={s.label}>{t(meta.labelKey)}</span>
        <span style={s.desc}>{t(meta.descKey)}</span>
        {findingFiles > 0 && (
          <span className="tnum" style={s.findings} aria-label={t("smartDiff.filesWithFindings", { count: findingFiles })}>
            ● {findingFiles}
          </span>
        )}
        <span className="tnum" style={s.count}>
          {t("smartDiff.filesCount", { count: files.length })}
        </span>
      </button>
      {open && (
        <div style={s.body}>
          <DiffViewer files={files} commenting={commenting} findings={findings} target={target} />
        </div>
      )}
    </div>
  );
}
