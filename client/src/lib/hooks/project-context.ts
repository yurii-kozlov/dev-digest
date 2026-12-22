/* hooks/project-context.ts — M5 project context: the repo document catalog
   (N6 page) and the ordered doc links of agents and skills (Context tabs). */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  ContextDocLink,
  CreateProjectDocBody,
  CreateProjectFolderBody,
  ProjectDocContent,
  ProjectDocList,
  SaveProjectDocBody,
} from "@devdigest/shared";

/** How often the catalog is re-read while an index run is in flight. */
const INDEX_POLL_MS = 2000;

export const projectContextKeys = {
  all: ["project-context"] as const,
  list: (repoId: string | null | undefined) => ["project-context", "list", repoId] as const,
  doc: (repoId: string | null | undefined, path: string | null | undefined) =>
    ["project-context", "doc", repoId, path] as const,
  agentLinks: (agentId: string | null | undefined) =>
    ["project-context", "agent-links", agentId] as const,
  skillLinks: (skillId: string | null | undefined) =>
    ["project-context", "skill-links", skillId] as const,
};

export function useProjectDocs(repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.list(repoId),
    queryFn: () => api.get<ProjectDocList>(`/repos/${repoId}/context-docs`),
    enabled: !!repoId,
    refetchInterval: (query) =>
      query.state.data?.index.state === "running" ? INDEX_POLL_MS : false,
  });
}

export function useProjectDoc(
  repoId: string | null | undefined,
  path: string | null | undefined,
) {
  return useQuery({
    queryKey: projectContextKeys.doc(repoId, path),
    queryFn: () =>
      api.get<ProjectDocContent>(
        `/repos/${repoId}/context-docs/content?path=${encodeURIComponent(path ?? "")}`,
      ),
    enabled: !!repoId && !!path,
    retry: false,
  });
}

function useInvalidateCatalog(repoId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: projectContextKeys.list(repoId) });
}

export function useSaveProjectDoc(repoId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateCatalog(repoId);
  return useMutation({
    mutationFn: (body: SaveProjectDocBody) =>
      api.put<ProjectDocContent>(`/repos/${repoId}/context-docs/content`, body),
    onSuccess: (data) => {
      qc.setQueryData(projectContextKeys.doc(repoId, data.path), data);
      invalidate();
    },
  });
}

export function useCreateProjectDoc(repoId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateCatalog(repoId);
  return useMutation({
    mutationFn: (body: CreateProjectDocBody) =>
      api.post<ProjectDocContent>(`/repos/${repoId}/context-docs`, body),
    onSuccess: (data) => {
      qc.setQueryData(projectContextKeys.doc(repoId, data.path), data);
      invalidate();
    },
  });
}

export function useCreateProjectFolder(repoId: string) {
  const invalidate = useInvalidateCatalog(repoId);
  return useMutation({
    mutationFn: (body: CreateProjectFolderBody) =>
      api.post<{ path: string }>(`/repos/${repoId}/context-folders`, body),
    onSuccess: invalidate,
  });
}

export function useRefreshProjectDocs(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ProjectDocList>(`/repos/${repoId}/context-docs/refresh`),
    // The 202 body carries state `running`; seeding it starts the polling.
    onSuccess: (data) =>
      qc.setQueryData<ProjectDocList>(projectContextKeys.list(repoId), (old) =>
        data?.docs ? data : old && data ? { ...old, ...data, docs: old.docs } : old,
      ),
  });
}

/** Replace an ordered doc-link list. Not optimistic: the caller disables its controls while
   `saving`, the cache is set from the response, and on error the server list is refetched. */
function useSetContextDocs(
  key: (id: string) => readonly unknown[],
  basePath: "agents" | "skills",
) {
  const qc = useQueryClient();
  const [saveFailed, setSaveFailed] = React.useState(false);
  const [savedCount, setSavedCount] = React.useState(0);
  const mutation = useMutation({
    mutationFn: ({ id, paths }: { id: string; paths: string[] }) =>
      api.put<ContextDocLink[]>(`/${basePath}/${id}/context-docs`, { paths }),
    onMutate: () => setSaveFailed(false),
    onError: (_e, { id }) => {
      setSaveFailed(true);
      qc.invalidateQueries({ queryKey: key(id) });
    },
    onSuccess: (data, { id }) => {
      qc.setQueryData(key(id), data);
      setSavedCount((n) => n + 1);
      // Attachment counts ("Used by N agents") change on the catalog.
      qc.invalidateQueries({ queryKey: [...projectContextKeys.all, "list"] });
    },
  });
  return { mutate: mutation.mutate, saving: mutation.isPending, saveFailed, savedCount };
}

export function useAgentContextDocs(agentId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.agentLinks(agentId),
    queryFn: () => api.get<ContextDocLink[]>(`/agents/${agentId}/context-docs`),
    enabled: !!agentId,
  });
}

export function useSetAgentContextDocs() {
  return useSetContextDocs(projectContextKeys.agentLinks, "agents");
}

export function useSkillContextDocs(skillId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.skillLinks(skillId),
    queryFn: () => api.get<ContextDocLink[]>(`/skills/${skillId}/context-docs`),
    enabled: !!skillId,
  });
}

export function useSetSkillContextDocs() {
  return useSetContextDocs(projectContextKeys.skillLinks, "skills");
}
