/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV, type Severity } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line } from "../helpers";
import { worstSeverity } from "../findings";
import { s, lineRowFor, lineSignFor, findingStripeFor, findingLabelFor } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  findings,
  renderFinding,
  highlighted,
  rowRef,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  /** Review findings anchored to this line. */
  findings?: FindingRecord[];
  renderFinding?: (f: FindingRecord) => React.ReactNode;
  /** The line a link points at. */
  highlighted?: boolean;
  rowRef?: React.Ref<HTMLDivElement>;
}) {
  const t = useTranslations("shell");
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const showAdd = hover && !!target && !composing;

  const lineFindings = findings ?? [];
  const worst = worstSeverity(lineFindings);
  const sev = worst ? SEV[worst as Severity] : undefined;
  const SevIcon = sev ? Icon[sev.icon] : null;
  const rowStyle = sev ? { ...lineRowFor(ln.kind), ...findingStripeFor(sev.c) } : lineRowFor(ln.kind);
  const lineNoStyle: React.CSSProperties = { ...s.lineNo, position: "relative" };

  return (
    <div
      style={cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        ref={rowRef}
        aria-current={highlighted ? "location" : undefined}
        style={highlighted ? { ...rowStyle, ...s.targetLine } : rowStyle}
      >
        <span className="mono tnum" style={highlighted ? { ...lineNoStyle, ...s.targetLineNo } : lineNoStyle}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {sev && worst && SevIcon && (
          <span style={findingLabelFor(sev.c)}>
            <SevIcon size={11} />
            {t(`diffViewer.findingLabel.${worst}`)}
          </span>
        )}
      </div>

      {renderFinding && lineFindings.length > 0 && (
        <div style={cs.thread}>
          {lineFindings.map((f) => (
            <React.Fragment key={f.id}>{renderFinding(f)}</React.Fragment>
          ))}
        </div>
      )}

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
