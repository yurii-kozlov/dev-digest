"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { FindingCard } from "../FindingCard";
import { RoleGroup } from "./_components/RoleGroup";
import { OrderToggle } from "./_components/OrderToggle";
import type { DiffOrder } from "./constants";
import { diffTotals, findingLinesByPath, findingsByPath, groupFiles, latestReview } from "./helpers";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  /** owner/repo + head sha — used to deep-link a finding's file:line to GitHub. */
  repoFullName?: string | null;
  headSha?: string | null;
}

export function DiffTab({ prId, files, canComment, repoFullName, headSha }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  const { data: reviews, isSuccess: reviewsLoaded } = usePrReviews(prId);
  const latest = latestReview(reviews);
  const { data: smartDiff } = useSmartDiff(prId, latest?.id);
  const action = useFindingAction();
  const [order, setOrder] = React.useState<DiffOrder>("smart");
  // One toggle for GitHub comments AND finding cards. Shown by default so a review's
  // findings sit next to the code; hide to read a clean diff (stripes and dots remain).
  const [showComments, setShowComments] = React.useState(true);

  const findingCount = latest?.findings.length ?? 0;
  const commentCount = (comments?.length ?? 0) + findingCount;
  const noReviewYet = reviewsLoaded && (reviews?.length ?? 0) === 0;
  const totals = React.useMemo(() => diffTotals(files), [files]);
  const groups = React.useMemo(() => (smartDiff ? groupFiles(smartDiff, files) : null), [smartDiff, files]);

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const findings: DiffFindingApi = {
    findingLinesByPath: findingLinesByPath(smartDiff),
    findingsByPath: findingsByPath(latest),
    showCards: showComments,
    renderFinding: (f) => (
      <FindingCard
        f={f}
        defaultExpanded
        pending={action.isPending}
        repoFullName={repoFullName}
        headSha={headSha}
        onAction={(act, reply) => {
          if (prId) action.mutate({ findingId: f.id, action: act, reply, prId });
        }}
      />
    ),
  };

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <OrderToggle value={order} onChange={setOrder} />
            {commentCount > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {t(showComments ? "smartDiff.hideComments" : "smartDiff.showComments", { count: commentCount })}
              </Button>
            )}
          </div>
        }
      >
        {t("smartDiff.sectionTitle")}
      </SectionLabel>
      <div className="tnum" style={{ fontSize: 13, color: "var(--text-muted)", margin: "-8px 0 14px" }}>
        {t.rich("smartDiff.summary", {
          files: totals.files,
          additions: totals.additions,
          deletions: totals.deletions,
          add: (chunks) => <span style={{ color: "var(--code-add-text)" }}>{chunks}</span>,
          del: (chunks) => <span style={{ color: "var(--code-del-text)" }}>{chunks}</span>,
        })}
      </div>
      {noReviewYet && (
        <div role="status" style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "-6px 0 14px" }}>
          {t("smartDiff.noReviewYet")}
        </div>
      )}
      {order === "smart" && groups ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {groups.map((g) => (
            <RoleGroup
              key={g.role}
              role={g.role}
              files={g.files}
              findingFiles={g.findingFiles}
              commenting={commenting}
              findings={findings}
            />
          ))}
        </div>
      ) : (
        <DiffViewer files={files} commenting={commenting} findings={findings} />
      )}
    </section>
  );
}
