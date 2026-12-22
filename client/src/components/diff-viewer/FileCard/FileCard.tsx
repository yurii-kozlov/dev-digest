/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  cs,
  type DiffCommentApi,
} from "../comments";
import { partitionFindings, type DiffFindingApi } from "../findings";
import type { DiffViewTarget } from "../target";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Findings anchored to a given parsed line (RIGHT=new line). */
function findingsForLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  if (matched.size === 0) return [];
  const out: FindingRecord[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

export function FileCard({
  file,
  commenting,
  findings,
  target,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  target?: DiffViewTarget;
}) {
  const t = useTranslations("shell");
  const isTarget = target?.path === file.path;
  const [open, setOpen] = React.useState(
    isTarget || (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);

  const targetIndex =
    isTarget && target.line != null ? lines.findIndex((ln) => ln.newNo === target.line) : -1;
  const cardRef = React.useRef<HTMLDivElement>(null);
  const lineRef = React.useRef<HTMLDivElement>(null);
  const reveal = isTarget && target.reveal;
  const onRevealed = target?.onRevealed;
  React.useEffect(() => {
    if (!reveal) return;
    const line = lineRef.current;
    if (line) line.scrollIntoView({ block: "center" });
    else cardRef.current?.scrollIntoView({ block: "start" });
    cardRef.current?.focus({ preventScroll: true });
    onRevealed?.();
  }, [reveal, onRevealed]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  // Review findings anchor on RIGHT:<start_line>; the rest go to the bottom of the body.
  const fileFindings = findings?.findingsByPath.get(file.path);
  const { findingsMatched, unanchoredFindings } = React.useMemo(() => {
    if (!fileFindings || fileFindings.length === 0) {
      return { findingsMatched: new Map<string, FindingRecord[]>(), unanchoredFindings: [] };
    }
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    const { matched: m, unanchored } = partitionFindings(fileFindings, renderedKeys);
    return { findingsMatched: m, unanchoredFindings: unanchored };
  }, [fileFindings, lines]);
  const showFindingCards = findings?.showCards ?? true;
  const hasFindings = (findings?.findingLinesByPath.get(file.path)?.length ?? 0) > 0;

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div
      ref={cardRef}
      style={isTarget ? { ...s.fileCard, ...s.targetFileCard } : s.fileCard}
      {...(isTarget ? { tabIndex: -1, role: "group", "aria-label": file.path } : {})}
    >
      <div onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {hasFindings && (
          <span
            data-testid="file-finding-dot"
            role="img"
            aria-label={t("diffViewer.hasFindings")}
            title={t("diffViewer.hasFindings")}
            style={s.findingDot}
          />
        )}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                findings={findingsForLine(ln, findingsMatched)}
                renderFinding={showFindingCards ? findings?.renderFinding : undefined}
                highlighted={i === targetIndex}
                rowRef={i === targetIndex ? lineRef : undefined}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && showFindingCards && unanchoredFindings.length > 0 && (
            <div style={cs.outdatedWrap}>
              <div style={cs.outdatedTitle}>
                {t("diffViewer.unanchoredFindings", { count: unanchoredFindings.length })}
              </div>
              {unanchoredFindings.map((f) => (
                <React.Fragment key={f.id}>{findings.renderFinding(f)}</React.Fragment>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
