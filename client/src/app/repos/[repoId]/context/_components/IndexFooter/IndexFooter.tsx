/* IndexFooter — the chunk index state under the list: idle / running / failed. */
import { useTranslations } from "next-intl";
import type { ProjectContextIndexStatus } from "@devdigest/shared";
import { agoParts } from "../../_lib/helpers";

export function IndexFooter({ index }: { index: ProjectContextIndexStatus }) {
  const t = useTranslations("context.page.index");
  let text: string;
  if (index.state === "running") {
    text = t("running");
  } else if (index.state === "failed") {
    text = index.error ? t("failedCause", { error: index.error }) : t("failed");
  } else {
    const ago = index.indexed_at ? agoParts(index.indexed_at, Date.now()) : null;
    text = ago
      ? t("idle", { files: index.indexed_files, chunks: index.chunks, when: t(ago.unit, { count: ago.count }) })
      : t("idleNever", { files: index.indexed_files, chunks: index.chunks });
  }
  return (
    <div
      data-state={index.state}
      style={{
        padding: "10px 14px",
        borderTop: "1px solid var(--border)",
        fontSize: 12,
        color: index.state === "failed" ? "var(--crit)" : "var(--text-muted)",
      }}
    >
      {text}
    </div>
  );
}
