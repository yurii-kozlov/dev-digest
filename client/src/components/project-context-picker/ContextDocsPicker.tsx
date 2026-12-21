/* ContextDocsPicker — attach repo documents to an agent or a skill, set their
   order (= order of the project-context blocks in the prompt). Owner-agnostic:
   the caller passes the saved links and a save callback. Reorder by native
   drag-and-drop or the Move up/down buttons; every change saves the full list. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, Icon, Skeleton } from "@devdigest/ui";
import type { ContextDocLink } from "@devdigest/shared";
import { useProjectDocs } from "../../lib/hooks/project-context";
import { DetachedLinks } from "./DetachedLinks";
import { DocPreviewDrawer } from "./DocPreviewDrawer";
import {
  attachUpdate,
  buildRows,
  detachUpdate,
  formatTokens,
  isSizeUnknown,
  isTooLarge,
  matchesFilter,
  middleTruncate,
  moveUpdate,
  shiftUpdate,
  splitPath,
  totalTokens,
  type PathsUpdate,
} from "./helpers";
import { s } from "./styles";

const NAME_MAX_CHARS = 40;
const FOLDER_MAX_CHARS = 48;

export function ContextDocsPicker({
  repoId,
  repoName,
  links,
  saving,
  saveFailed,
  savedCount,
  onSave,
}: {
  repoId: string;
  repoName: string;
  /** Last saved (server-backed) attached list. */
  links: readonly ContextDocLink[];
  /** A save is in flight: every editing control is disabled. */
  saving: boolean;
  saveFailed: boolean;
  /** Increments each time a save fully resolves (drives the "Saved" announcement). */
  savedCount: number;
  /** Replace the attached list with `paths` (full ordered list). */
  onSave: (paths: string[]) => void;
}) {
  const t = useTranslations("agents");
  const { data: catalog, isLoading, isError, refetch } = useProjectDocs(repoId);
  const [query, setQuery] = React.useState("");
  const [dragFrom, setDragFrom] = React.useState<string | null>(null);
  const [dragOver, setDragOver] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState("");

  // Announce save results (WCAG 4.1.3); skip the initial render.
  // The change being saved; repeated with "Saved." so "Saving…" does not swallow it.
  const lastChange = React.useRef("");
  const prevSaved = React.useRef(savedCount);
  React.useEffect(() => {
    if (savedCount !== prevSaved.current) {
      const change = lastChange.current;
      setAnnouncement(change ? t("context.announceSavedChange", { change }) : t("context.announceSaved"));
    }
    prevSaved.current = savedCount;
  }, [savedCount, t]);
  React.useEffect(() => {
    if (saveFailed) setAnnouncement(t("context.saveError"));
  }, [saveFailed, t]);

  const rows = React.useMemo(() => buildRows(catalog?.docs ?? [], links), [catalog, links]);
  const attachedPaths = rows.filter((r) => r.attached).map((r) => r.path);
  const truncated = catalog?.truncated ?? false;
  const total = totalTokens(rows);
  const totalUnknown = rows.some((r) => isSizeUnknown(r, truncated));
  const budget = catalog?.budget_tokens ?? 0;
  const filtering = query.trim().length > 0;
  const visible = rows.filter((r) => matchesFilter(r.path, query));

  // Announce the outcome (polite live region) with the new token total.
  const announce = (key: "announceAttached" | "announceDetached" | "announceMoved", path: string, next: string[]) => {
    const nextRows = next.map((p) => rows.find((r) => r.path === p));
    const tokens = nextRows.reduce((sum, r) => sum + (r?.doc && !isTooLarge(r.doc) ? r.doc.tokens : 0), 0);
    // A newly attached path always comes from the catalog, so its size is known.
    const unknown = nextRows.some((r) => isSizeUnknown(r, truncated));
    const message = t(`context.${key}`, {
      path,
      position: next.indexOf(path) + 1,
      count: next.length,
      tokens: `${formatTokens(tokens)}${unknown ? "+" : ""}`,
    });
    lastChange.current = message;
    setAnnouncement(message);
  };
  const apply = (
    key: "announceAttached" | "announceDetached" | "announceMoved",
    path: string,
    update: PathsUpdate,
  ) => {
    if (saving) return;
    const next = update(attachedPaths);
    onSave(next);
    announce(key, path, next);
  };
  const attach = (path: string) => apply("announceAttached", path, attachUpdate(path));
  const detach = (path: string) => apply("announceDetached", path, detachUpdate(path));
  const toggle = (path: string, on: boolean) => (on ? attach(path) : detach(path));
  const shift = (path: string, delta: number) => apply("announceMoved", path, shiftUpdate(path, delta));
  const drop = (from: string, to: string) => apply("announceMoved", from, moveUpdate(from, to));

  if (isLoading) return <Skeleton height={200} />;
  if (isError || !catalog) {
    return (
      <DetachedLinks
        links={links}
        saving={saving}
        saveFailed={saveFailed}
        onRetry={() => refetch()}
        onSave={onSave}
      />
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <span style={s.count}>
          {t("context.attachedCount", { attached: attachedPaths.length, total: catalog.docs.length })}
        </span>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.filterIcon} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("context.filterPlaceholder")}
            aria-label={t("context.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>

      <div role="status" aria-live="polite" style={s.srOnly}>
        {saving ? t("context.saving") : announcement}
      </div>
      {saving && <div style={s.notice("warn")}>{t("context.saving")}</div>}

      {saveFailed && (
        <div role="alert" style={s.notice("error")}>
          {t("context.saveError")}
        </div>
      )}
      {catalog.truncated && <div style={s.notice("warn")}>{t("context.truncated")}</div>}

      {rows.length === 0 && <div style={s.empty}>{t("context.empty", { repo: repoName })}</div>}
      {rows.length > 0 && visible.length === 0 && <div style={s.empty}>{t("context.noMatch")}</div>}

      <ul style={s.list}>
        {visible.map((r) => {
          const { folder, name } = splitPath(r.path);
          const idx = attachedPaths.indexOf(r.path);
          const canDrag = r.attached && !filtering && !saving;
          return (
            <li
              key={r.path}
              data-testid={`context-row-${r.path}`}
              draggable={canDrag}
              onDragStart={(e) => {
                setDragFrom(r.path);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (dragFrom == null || !r.attached) return;
                e.preventDefault();
                setDragOver(r.path);
              }}
              onDragLeave={() => setDragOver((o) => (o === r.path ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom != null && dragFrom !== r.path && r.attached) {
                  drop(dragFrom, r.path);
                }
                setDragFrom(null);
                setDragOver(null);
              }}
              onDragEnd={() => {
                setDragFrom(null);
                setDragOver(null);
              }}
              style={s.row(dragOver === r.path && dragFrom !== r.path, !r.attached)}
            >
              <span style={s.grip(canDrag)} aria-hidden="true">
                <Icon.GripVertical size={16} />
              </span>
              <span
                title={t("context.attachLabel", { path: r.path })}
                aria-disabled={saving}
                style={saving ? { ...s.check, pointerEvents: "none", opacity: 0.5 } : s.check}
              >
                <Checkbox
                  checked={r.attached}
                  onChange={(v) => toggle(r.path, v)}
                  label={<span style={s.srOnly}>{t("context.attachLabel", { path: r.path })}</span>}
                />
              </span>
              <span className="mono" style={s.path} title={r.path}>
                <span style={s.srOnly}>{r.path}</span>
                <span style={s.name} aria-hidden="true">
                  {middleTruncate(name, NAME_MAX_CHARS)}
                </span>
                {folder && (
                  <span style={s.folder} aria-hidden="true">
                    {middleTruncate(folder, FOLDER_MAX_CHARS)}
                  </span>
                )}
                {!r.doc && (
                  <span style={s.missing}>
                    {isSizeUnknown(r, truncated) ? t("context.sizeUnknown") : t("context.notFound", { repo: repoName })}
                  </span>
                )}
              </span>
              {r.doc && <span style={s.typeLabel}>{t(`context.type.${r.doc.type}`)}</span>}
              {r.doc && <span style={s.typeLabel}>{t("context.tokens", { count: formatTokens(r.doc.tokens) })}</span>}
              {isTooLarge(r.doc) && <span style={s.missing}>{t("context.tooLarge")}</span>}
              {r.doc ? (
                <button
                  type="button"
                  style={s.textBtn}
                  aria-label={t("context.previewLabel", { path: r.path })}
                  onClick={() => setPreview(r.path)}
                >
                  {t("context.preview")}
                </button>
              ) : (
                <button
                  type="button"
                  style={s.textBtn}
                  aria-label={t("context.detachLabel", { path: r.path })}
                  disabled={saving}
                  aria-disabled={saving}
                  onClick={() => detach(r.path)}
                >
                  {t("context.detach")}
                </button>
              )}
              {r.attached && (
                <>
                  <button
                    type="button"
                    style={s.iconBtn}
                    aria-label={t("context.moveUp", { path: r.path })}
                    disabled={saving || idx === 0}
                    onClick={() => shift(r.path, -1)}
                  >
                    <Icon.ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    style={s.iconBtn}
                    aria-label={t("context.moveDown", { path: r.path })}
                    disabled={saving || idx === attachedPaths.length - 1}
                    onClick={() => shift(r.path, 1)}
                  >
                    <Icon.ArrowDown size={14} />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>

      <div style={s.total}>
        {t("context.totalTokens", { tokens: `${formatTokens(total)}${totalUnknown ? "+" : ""}` })}
      </div>
      {total > budget && (
        <div role="alert" style={s.notice("warn")}>
          {t("context.overBudget", { budget: formatTokens(budget) })}
        </div>
      )}
      {total <= budget && totalUnknown && (
        <div style={s.notice("warn")}>{t("context.budgetUnknown", { budget: formatTokens(budget) })}</div>
      )}

      {preview && (
        <DocPreviewDrawer
          repoId={repoId}
          path={preview}
          attached={attachedPaths.includes(preview)}
          onToggle={(on) => toggle(preview, on)}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
