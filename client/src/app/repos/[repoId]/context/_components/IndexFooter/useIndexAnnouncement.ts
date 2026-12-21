/* useIndexAnnouncement — tells the page's live region when an index run ends
   (SPEC-05 NFR-4): running → idle or running → failed. */
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import type { ProjectContextIndexStatus } from "@devdigest/shared";

export function useIndexAnnouncement(
  index: ProjectContextIndexStatus | undefined,
  announce: (message: string) => void,
): void {
  const t = useTranslations("context.page.index");
  const previous = useRef<ProjectContextIndexStatus["state"] | undefined>(undefined);
  useEffect(() => {
    if (!index) return;
    const was = previous.current;
    previous.current = index.state;
    if (was !== "running") return;
    if (index.state === "idle") {
      announce(t("announceUpdated", { files: index.indexed_files, chunks: index.chunks }));
    } else if (index.state === "failed") {
      announce(index.error ? t("failedCause", { error: index.error }) : t("failed"));
    }
  }, [index, announce, t]);
}
