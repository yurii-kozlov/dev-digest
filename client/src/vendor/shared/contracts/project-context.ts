import { z } from 'zod';

/**
 * Project context (M5): repo documents (specs / docs / insights) that agents and
 * skills attach by path and that every run injects as untrusted prompt blocks.
 */

export const ProjectDocType = z.enum(['specs', 'docs', 'insights']);
export type ProjectDocType = z.infer<typeof ProjectDocType>;

export const ProjectDocOrigin = z.enum(['repo', 'studio']);
export type ProjectDocOrigin = z.infer<typeof ProjectDocOrigin>;

export const ProjectDoc = z.object({
  /** Repo-relative, "/"-separated. */
  path: z.string(),
  type: ProjectDocType,
  size_bytes: z.number().int(),
  tokens: z.number().int(),
  used_by_agents: z.number().int(),
  /** Share (0-100) of the doc's inline code references found in the repo; null when it has none. */
  coverage: z.number().int().min(0).max(100).nullable(),
  /** sha256 of the effective text. */
  version: z.string(),
  origin: ProjectDocOrigin,
  /** Studio-saved doc whose repo file changed since the save. */
  upstream_changed: z.boolean(),
});
export type ProjectDoc = z.infer<typeof ProjectDoc>;

export const ProjectContextIndexStatus = z.object({
  state: z.enum(['idle', 'running', 'failed']),
  indexed_files: z.number().int(),
  chunks: z.number().int(),
  indexed_at: z.string().nullable(),
  error: z.string().nullable(),
});
export type ProjectContextIndexStatus = z.infer<typeof ProjectContextIndexStatus>;

export const ProjectDocList = z.object({
  repo_id: z.string(),
  globs: z.array(z.string()),
  branch: z.string(),
  budget_tokens: z.number().int(),
  docs: z.array(ProjectDoc),
  folders: z.array(z.string()),
  truncated: z.boolean(),
  index: ProjectContextIndexStatus,
});
export type ProjectDocList = z.infer<typeof ProjectDocList>;

export const ProjectDocContent = ProjectDoc.extend({ content: z.string() });
export type ProjectDocContent = z.infer<typeof ProjectDocContent>;

export const ContextDocPathQuery = z.object({ path: z.string().min(1).max(512) });
export type ContextDocPathQuery = z.infer<typeof ContextDocPathQuery>;

export const SaveProjectDocBody = z.object({
  path: z.string().min(1).max(512),
  content: z.string(),
  base_version: z.string(),
});
export type SaveProjectDocBody = z.infer<typeof SaveProjectDocBody>;

export const CreateProjectDocBody = z.object({
  path: z.string().min(1).max(512),
  content: z.string(),
});
export type CreateProjectDocBody = z.infer<typeof CreateProjectDocBody>;

export const CreateProjectFolderBody = z.object({ path: z.string().min(1).max(512) });
export type CreateProjectFolderBody = z.infer<typeof CreateProjectFolderBody>;

export const ContextDocLink = z.object({
  path: z.string(),
  order: z.number().int(),
  type: ProjectDocType,
});
export type ContextDocLink = z.infer<typeof ContextDocLink>;

/** Ordered, unique, at most 50 paths. Path syntax is checked by the server (`invalid_doc_path`). */
export const SetContextDocsBody = z
  .object({ paths: z.array(z.string().max(512)).max(50) })
  .refine((b) => new Set(b.paths).size === b.paths.length, {
    message: 'paths must be unique',
    path: ['paths'],
  });
export type SetContextDocsBody = z.infer<typeof SetContextDocsBody>;

export const ProjectContextDetailStatus = z.enum([
  'included',
  'missing',
  'unreadable',
  'too_large',
  'invalid_path',
  'over_budget',
]);
export type ProjectContextDetailStatus = z.infer<typeof ProjectContextDetailStatus>;

/** One attached doc as resolved for a run (in prompt order). */
export const ProjectContextDetail = z.object({
  path: z.string(),
  type: ProjectDocType,
  origin: z.enum(['agent', 'skill']),
  skill_name: z.string().nullable(),
  tokens: z.number().int(),
  status: ProjectContextDetailStatus,
});
export type ProjectContextDetail = z.infer<typeof ProjectContextDetail>;
