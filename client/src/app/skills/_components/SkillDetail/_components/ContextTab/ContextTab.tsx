/* ContextTab — project documents a skill brings along; every agent using the
   skill inherits them. Binds the shared picker to the skill's doc links. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useSkillContextDocs, useSetSkillContextDocs } from "../../../../../../lib/hooks/project-context";
import { useActiveRepo } from "../../../../../../lib/repo-context";
import { ContextDocsPicker, DetachedLinks } from "../../../../../../components/project-context-picker";
import { s } from "./styles";

export function ContextTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const { activeRepo } = useActiveRepo();
  const { data: links, isLoading, isError, refetch } = useSkillContextDocs(skill.id);
  const setDocs = useSetSkillContextDocs();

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
          onSave={(paths) => setDocs.mutate({ id: skill.id, paths })}
        />
      </>
    );
  }

  const ordered = [...links].sort((a, b) => a.order - b.order);
  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("context.title")}</h2>
      <p style={s.note}>{t("context.inheritNote")}</p>
      <ContextDocsPicker
        repoId={activeRepo.id}
        repoName={activeRepo.full_name}
        links={links}
        saving={setDocs.saving}
      saveFailed={setDocs.saveFailed}
        savedCount={setDocs.savedCount}
        onSave={(paths) => setDocs.mutate({ id: skill.id, paths })}
      />
      <div style={s.serializes}>
        <div style={s.serializesTitle}>{t("context.serializesAs")}</div>
        {ordered.length === 0 ? (
          <span>{t("context.serializesEmpty")}</span>
        ) : (
          <ol className="mono" style={s.serializesList}>
            {ordered.map((l) => (
              <li key={l.path}>{l.path}</li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
