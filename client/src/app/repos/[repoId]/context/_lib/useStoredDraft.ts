/* useStoredDraft — the life of one unsaved draft next to draft-storage: remembers the
   document version editing started from, restores a stored draft on mount, persists a
   dirty one and clears it (SPEC-05 AC-7, EC-9). */
import { useCallback, useEffect, useRef, useState } from "react";
import { clearDraft, readDraft, writeDraft, type StoredDraft } from "./draft-storage";

export function useStoredDraft(
  repoId: string,
  {
    doc,
    text,
    dirty,
    onRestore,
    onStale,
  }: {
    /** Latest fetched copy of the selected document. */
    doc: { path: string; version: string } | undefined;
    text: string | null;
    dirty: boolean;
    onRestore: (stored: StoredDraft) => void;
    /** A restored draft was built on an older version than the latest one. */
    onStale: () => void;
  },
) {
  // Fixed when editing starts: a later refetch must not move it under an open draft.
  const [baseVersion, setBaseVersion] = useState<string | null>(null);
  const [restored, setRestored] = useState<string | null>(null);
  const restoredVersion = useRef<string | null>(null);

  useEffect(() => {
    const stored = readDraft(repoId);
    if (!stored) return;
    restoredVersion.current = stored.version;
    setBaseVersion(stored.version);
    setRestored(stored.path);
    onRestore(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
  }, []);

  useEffect(() => {
    if (dirty && doc && text !== null && baseVersion !== null) {
      writeDraft(repoId, { path: doc.path, version: baseVersion, text });
    }
  }, [dirty, doc, text, baseVersion, repoId]);

  useEffect(() => {
    if (doc && restoredVersion.current !== null) {
      if (doc.version !== restoredVersion.current) onStale();
      restoredVersion.current = null;
    }
  }, [doc, onStale]);

  /** Forget the draft, its base version and the restore notice. */
  const clear = useCallback(() => {
    clearDraft(repoId);
    setBaseVersion(null);
    setRestored(null);
  }, [repoId]);

  return { baseVersion, begin: setBaseVersion, restored, clear };
}
