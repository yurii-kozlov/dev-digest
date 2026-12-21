/* DocViewer — header (file name, Preview/Edit, type, tokens, "Used by N agents", coverage)
   plus the body: rendered markdown in Preview, or the DocEditor in Edit. The text is
   untrusted and goes through the `Markdown` primitive only (no raw HTML); the path is
   rendered as text. Prose styles live in globals.css under `.dd-prose`. */
import { useTranslations } from "next-intl";
import type { ProjectDocContent } from "@devdigest/shared";
import { Icon, Markdown } from "@devdigest/ui";
import { CoverageRing } from "../CoverageRing";
import { DocEditor } from "../DocEditor";
import { styles } from "./styles";

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

export function DocViewer({
  doc,
  editing,
  draft,
  saving,
  conflict,
  onEdit,
  onPreview,
  onDraftChange,
  onSave,
  onCancel,
  onReloadLatest,
  onCopy,
}: {
  doc: ProjectDocContent;
  editing: boolean;
  draft: string;
  saving: boolean;
  conflict: boolean;
  onEdit: () => void;
  onPreview: () => void;
  onDraftChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onReloadLatest: () => void;
  onCopy: () => void;
}) {
  const t = useTranslations("context.page");
  const name = baseName(doc.path);
  return (
    <section aria-label={doc.path} style={styles.card}>
      <header style={styles.header}>
        <h2 className="mono" style={styles.title} title={doc.path}>
          {name}
          {name !== doc.path && <span style={styles.srOnly}> ({doc.path})</span>}
        </h2>
        <div role="group" aria-label={t("doc.viewMode")} style={styles.segmented}>
          <button type="button" aria-pressed={!editing} onClick={onPreview} disabled={saving} style={styles.segment(!editing)}>
            {t("doc.preview")}
          </button>
          <button type="button" aria-pressed={editing} onClick={onEdit} disabled={saving} style={styles.segment(editing)}>
            {t("doc.edit")}
          </button>
        </div>
        <div style={styles.meta}>
          <span style={styles.typeChip}>{t(`types.${doc.type}`)}</span>
          <span>{t("doc.tokens", { count: doc.tokens })}</span>
          <span style={styles.metaItem}>
            <Icon.Cpu size={14} aria-hidden="true" />
            {t("doc.usedBy", { count: doc.used_by_agents })}
          </span>
          <CoverageRing coverage={doc.coverage} />
        </div>
      </header>
      {editing ? (
        <div style={styles.editor}>
          <DocEditor
            value={draft}
            saving={saving}
            conflict={conflict}
            onChange={onDraftChange}
            onSave={onSave}
            onCancel={onCancel}
            onReloadLatest={onReloadLatest}
            onCopy={onCopy}
          />
        </div>
      ) : (
        <div style={styles.body}>
          {doc.content ? (
            <div className="dd-prose" style={styles.prose}>
              <Markdown>{doc.content}</Markdown>
            </div>
          ) : (
            <div style={styles.empty}>{t("doc.emptyDoc")}</div>
          )}
        </div>
      )}
    </section>
  );
}
