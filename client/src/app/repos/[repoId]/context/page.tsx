/* Project Context — /repos/:repoId/context (Workspace). Browse, preview, edit, create
   and upload the repo's project documents that agents and skills attach. */
"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ProjectContextView } from "./_components/ProjectContextView";

export default function ProjectContextPage() {
  const t = useTranslations("context.page");
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const repo = activeRepo?.id === repoId ? activeRepo : undefined;
  const crumb = [{ label: t("crumbWorkspace") }, { label: t("crumbContext") }];

  return (
    <AppShell crumb={crumb}>
      {repoNotFound ? <RepoNotFound /> : <ProjectContextView key={repoId} repoId={repoId} repoName={repo?.name ?? ""} />}
    </AppShell>
  );
}
