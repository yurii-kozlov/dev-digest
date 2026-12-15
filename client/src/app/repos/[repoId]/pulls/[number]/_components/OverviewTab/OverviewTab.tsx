"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { BlastRadius } from "../BlastRadius";
import { IntentCard } from "../IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoId: string;
  repoFullName: string | null;
  headSha: string;
}

export function OverviewTab({ prId, prBody, repoId, repoFullName, headSha }: OverviewTabProps) {
  return (
    <>
      {/* Overview cards. Intent first (M3), so the user can check the task was
          understood before reading any review; Blast Radius (M4) shares the row. */}
      <div style={s.cards}>
        <IntentCard prId={prId} />
        <BlastRadius prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
      </div>

      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
