/* ContextTab — project documents attached to this agent (injected into every
   run as untrusted blocks). Binds the shared picker to the agent's doc links. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useAgentContextDocs, useSetAgentContextDocs } from "../../../../../../../lib/hooks/project-context";
import { useActiveRepo } from "../../../../../../../lib/repo-context";
import { ContextDocsPicker, DetachedLinks } from "../../../../../../../components/project-context-picker";

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  const { activeRepo } = useActiveRepo();
  const { data: links, isLoading, isError, refetch } = useAgentContextDocs(agent.id);
  const setDocs = useSetAgentContextDocs();

  if (isLoading) return <Skeleton height={200} />;
  if (isError || !links) return <ErrorState body={t("context.loadError")} onRetry={() => refetch()} />;
  if (!activeRepo) {
    return (
      <>
        <p>{t("context.noRepo")}</p>
        <DetachedLinks
          links={links}
          saving={setDocs.saving}
          saveFailed={setDocs.saveFailed}
          onSave={(paths) => setDocs.mutate({ id: agent.id, paths })}
        />
      </>
    );
  }

  return (
    <ContextDocsPicker
      repoId={activeRepo.id}
      repoName={activeRepo.full_name}
      links={links}
      saving={setDocs.saving}
      saveFailed={setDocs.saveFailed}
      savedCount={setDocs.savedCount}
      onSave={(paths) => setDocs.mutate({ id: agent.id, paths })}
    />
  );
}
