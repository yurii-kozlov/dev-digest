/* Onboarding Tour — /repos/:repoId/onboarding (Workspace). Not the Add repository
   screen, which lives at /onboarding. */
"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { OnboardingTourView } from "./_components/OnboardingTourView";

export default function OnboardingTourPage() {
  const t = useTranslations("onboarding");
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const repo = activeRepo?.id === repoId ? activeRepo : undefined;
  const crumb = [{ label: repo?.full_name ?? t("crumbWorkspace") }, { label: t("crumbTour") }];

  return (
    <AppShell crumb={crumb}>
      {repoNotFound ? (
        <RepoNotFound />
      ) : (
        <OnboardingTourView
          key={repoId}
          repoId={repoId}
          repoName={repo?.name ?? ""}
          repoFullName={repo?.full_name ?? null}
        />
      )}
    </AppShell>
  );
}
