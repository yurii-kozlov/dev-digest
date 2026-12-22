/* DetachedLinks — shown when no repository is active: the saved attached paths
   stay visible and detachable even though the document catalog cannot load. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ContextDocLink } from "@devdigest/shared";
import { detachUpdate, middleTruncate } from "./helpers";
import { s } from "./styles";

const PATH_MAX_CHARS = 80;

export function DetachedLinks({
  links,
  saving,
  saveFailed = false,
  onRetry,
  onSave,
}: {
  links: readonly ContextDocLink[];
  saving: boolean;
  saveFailed?: boolean;
  /** Set when the catalog failed to load: shows a Retry next to the notice. */
  onRetry?: () => void;
  onSave: (paths: string[]) => void;
}) {
  const t = useTranslations("agents");
  const ordered = [...links].sort((a, b) => a.order - b.order);

  // The list changes only once a save succeeds: announce when the detached path is gone.
  const pending = React.useRef<string | null>(null);
  const [announcement, setAnnouncement] = React.useState("");
  React.useEffect(() => {
    const path = pending.current;
    if (path === null || links.some((l) => l.path === path)) return;
    pending.current = null;
    setAnnouncement(t("context.announceDetachedSaved", { path }));
  }, [links, t]);
  React.useEffect(() => {
    if (saveFailed) pending.current = null;
  }, [saveFailed]);
  const detach = (path: string) => {
    pending.current = path;
    setAnnouncement("");
    onSave(detachUpdate(path)(ordered.map((x) => x.path)));
  };

  return (
    <div style={s.wrap}>
      <div role="alert" style={s.notice("warn")}>
        {t("context.loadError")}
        {onRetry && (
          <button type="button" style={s.textBtn} onClick={onRetry}>
            {t("context.retry")}
          </button>
        )}
      </div>
      <div role="status" aria-live="polite" style={s.srOnly}>
        {announcement}
      </div>
      {saveFailed && (
        <div role="alert" style={s.notice("error")}>
          {t("context.saveError")}
        </div>
      )}
      <ul style={s.list}>
        {ordered.map((l) => (
          <li key={l.path} data-testid={`context-row-${l.path}`} style={s.row(false, false)}>
            <span className="mono" style={s.path} title={l.path}>
              <span style={s.srOnly}>{l.path}</span>
              <span aria-hidden="true">{middleTruncate(l.path, PATH_MAX_CHARS)}</span>
            </span>
            <button
              type="button"
              style={s.textBtn}
              aria-label={t("context.detachLabel", { path: l.path })}
              disabled={saving}
              aria-disabled={saving}
              onClick={() => detach(l.path)}
            >
              {t("context.detach")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
