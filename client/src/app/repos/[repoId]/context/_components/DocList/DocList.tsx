/* DocList — the document rows of the active folder. Rows are plain buttons, so the
   list is operable by keyboard; long paths are cut in the middle (full path in the name). */
import { useTranslations } from "next-intl";
import type { ProjectDoc } from "@devdigest/shared";
import { Badge } from "@devdigest/ui";
import { ROW_PATH_MAX_CHARS } from "../../_lib/constants";
import { markerOf, middleTruncate } from "../../_lib/helpers";

const VISUALLY_HIDDEN = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

export function DocList({
  docs,
  selectedPath,
  onSelect,
}: {
  docs: ProjectDoc[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) {
  const t = useTranslations("context.page");
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, overflow: "auto", flex: 1 }}>
      {docs.map((doc) => {
        const marker = markerOf(doc);
        const selected = doc.path === selectedPath;
        return (
          <li key={doc.path}>
            <button
              type="button"
              aria-current={selected ? "true" : undefined}
              title={doc.path}
              onClick={() => onSelect(doc.path)}
              style={{
                position: "relative",
                display: "block",
                width: "100%",
                textAlign: "left",
                padding: "9px 14px",
                minHeight: 24,
                border: "none",
                borderBottom: "1px solid var(--border)",
                borderLeft: `3px solid ${selected ? "var(--accent)" : "transparent"}`,
                background: selected ? "var(--bg-elevated)" : "transparent",
                color: "var(--text-primary)",
                cursor: "pointer",
              }}
            >
              <span className="mono" aria-hidden="true" style={{ display: "block", fontSize: 13 }}>
                {middleTruncate(doc.path, ROW_PATH_MAX_CHARS)}
              </span>
              <span style={VISUALLY_HIDDEN}>{doc.path}</span>
              <span style={{ display: "flex", gap: 8, marginTop: 4, alignItems: "center", fontSize: 12 }}>
                <span style={{ color: "var(--text-muted)" }}>{t(`types.${doc.type}`)}</span>
                {marker && <Badge>{marker === "studio" ? t("studioMarker") : t("studioChangedMarker")}</Badge>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
