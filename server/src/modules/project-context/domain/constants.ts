/** Per-document cap (bytes). */
export const MAX_DOC_BYTES = 262_144;
/** Project-context token budget per run. */
export const PROJECT_CONTEXT_BUDGET_TOKENS = 16_000;
/** Attached paths per agent or skill. */
export const MAX_LINKS = 50;
/** Longest accepted repo-relative path. */
export const MAX_PATH = 512;
/** Listing cap of the catalog. */
export const MAX_LIST = 1000;
/** A chunk holds at most this many tokens. */
export const CHUNK_MAX_TOKENS = 800;
/** JobRunner kind of the doc chunk indexer. */
export const INDEX_JOB_KIND = 'project-context-index';
