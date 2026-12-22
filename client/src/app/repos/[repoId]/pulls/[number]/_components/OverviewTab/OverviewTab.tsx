"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { SectionLabel, Skeleton } from "@devdigest/ui";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";
import { diffTargetHref } from "../../_lib/diff-target";
import { BlastRadius } from "../BlastRadius";
import { IntentCard } from "../IntentCard";
import { PrBriefCard } from "../PrBriefCard";
import { ReviewFocus } from "../ReviewFocus";
import { RiskAreas } from "../RiskAreas";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoId: string;
  repoFullName: string | null;
  headSha: string;
  /** The head commit in the polled PR list; a change makes the brief be read again. */
  listHeadSha?: string | null;
}

export function OverviewTab({ prId, prBody, repoId, repoFullName, headSha, listHeadSha }: OverviewTabProps) {
  const pathname = usePathname();
  const brief = usePrBrief(prId, listHeadSha).data?.brief ?? null;
  const generating = useGenerateBrief(prId).isPending;
  const firstGeneration = generating && !brief;
  const fileHref = (file: string, line: number | null = null) => diffTargetHref(pathname, { file, line });

  return (
    <>
      <PrBriefCard prId={prId} listHeadSha={listHeadSha} />

      {/* Overview cards. Intent first (M3), so the user can check the task was
          understood before reading any review; Blast Radius (M4) shares the row. */}
      <div style={s.cards}>
        <IntentCard
          prId={prId}
          riskAreas={
            brief ? <RiskAreas key={brief.generated_at} risks={brief.risks.risks} fileHref={fileHref} /> : undefined
          }
          riskPlaceholder={
            firstGeneration ? (
              <div style={s.riskPlaceholder} aria-busy="true">
                <Skeleton width="60%" height={40} />
              </div>
            ) : undefined
          }
        />
        <BlastRadius prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
      </div>

      {(brief || firstGeneration) && <ReviewFocus items={brief?.review_focus ?? null} fileHref={fileHref} />}

      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
