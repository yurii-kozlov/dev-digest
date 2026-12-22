/* draft-storage — keeps an unsaved document draft per repo in sessionStorage, so switching
   repositories (which remounts the view) does not silently lose it (SPEC-05 EC-9). */

export interface StoredDraft {
  path: string;
  /** Document version the draft was based on. */
  version: string;
  text: string;
}

const key = (repoId: string) => `dd-context-draft:${repoId}`;

export function readDraft(repoId: string): StoredDraft | null {
  try {
    const raw = sessionStorage.getItem(key(repoId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredDraft>;
    return typeof v.path === "string" && typeof v.version === "string" && typeof v.text === "string"
      ? { path: v.path, version: v.version, text: v.text }
      : null;
  } catch {
    return null;
  }
}

export function writeDraft(repoId: string, draft: StoredDraft): void {
  try {
    sessionStorage.setItem(key(repoId), JSON.stringify(draft));
  } catch {
    /* storage full or unavailable: the in-page guard still applies */
  }
}

export function clearDraft(repoId: string): void {
  try {
    sessionStorage.removeItem(key(repoId));
  } catch {
    /* ignore */
  }
}
