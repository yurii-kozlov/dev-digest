/* FolderSelect — native folder picker used by the New file / New folder / Upload dialogs. */
import { useId } from "react";
import { useTranslations } from "next-intl";

export function FolderSelect({
  value,
  folders,
  disabled,
  onChange,
}: {
  value: string;
  folders: string[];
  disabled?: boolean;
  onChange: (folder: string) => void;
}) {
  const t = useTranslations("context.page.dialog");
  const id = useId();
  // Keep the current value selectable even when it is not a known folder yet.
  const options = folders.includes(value) || value === "" ? folders : [value, ...folders];
  return (
    <div style={{ marginBottom: 16 }}>
      <label htmlFor={id} style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 6 }}>
        {t("folder")}
      </label>
      <select
        id={id}
        className="mono"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: "100%",
          padding: "9px 10px",
          borderRadius: 7,
          border: "1px solid var(--border-strong)",
          background: "var(--bg-elevated)",
          color: "var(--text-primary)",
          fontSize: 13,
        }}
      >
        <option value="">{t("rootFolder")}</option>
        {options.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </select>
    </div>
  );
}
