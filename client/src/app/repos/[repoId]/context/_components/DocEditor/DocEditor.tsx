/* DocEditor — controlled markdown text field with Save / Cancel. Save is disabled
   while the request is in flight (SPEC-05 NFR-8). On a conflict the user's text stays
   and the banner offers "Reload latest" and "Copy my text" (AC-7). */
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";

export function DocEditor({
  value,
  saving,
  conflict,
  onChange,
  onSave,
  onCancel,
  onReloadLatest,
  onCopy,
}: {
  value: string;
  saving: boolean;
  conflict: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onReloadLatest: () => void;
  onCopy: () => void;
}) {
  const t = useTranslations("context.page.editor");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
      {conflict && (
        <div
          role="alert"
          style={{
            padding: "10px 12px",
            borderRadius: 7,
            border: "1px solid var(--warn)",
            background: "var(--warn-bg)",
            fontSize: 13,
          }}
        >
          <div style={{ fontWeight: 600 }}>{t("conflictTitle")}</div>
          <div style={{ color: "var(--text-secondary)", margin: "4px 0 8px" }}>{t("conflictBody")}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button size="sm" kind="secondary" onClick={onReloadLatest} disabled={saving}>
              {t("reloadLatest")}
            </Button>
            <Button size="sm" kind="tertiary" onClick={onCopy}>
              {t("copyMine")}
            </Button>
          </div>
        </div>
      )}
      <textarea
        aria-label={t("label")}
        className="mono"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        style={{
          flex: 1,
          minHeight: 320,
          width: "100%",
          resize: "vertical",
          padding: "10px 12px",
          borderRadius: 7,
          border: "1px solid var(--border-strong)",
          background: "var(--bg-elevated)",
          color: "var(--text-primary)",
          fontSize: 13,
          lineHeight: 1.5,
        }}
      />
      <div style={{ display: "flex", gap: 8 }}>
        <Button kind="primary" onClick={onSave} disabled={saving} loading={saving}>
          {saving ? t("saving") : t("save")}
        </Button>
        <Button kind="tertiary" onClick={onCancel} disabled={saving}>
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}
