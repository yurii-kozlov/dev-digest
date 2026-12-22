/* ProjectContextView — the Project Context page body for one repo: the document list
   (folder filter, New file / New folder / Upload / Refresh, index footer) beside the
   viewer/editor of the selected document. Server data stays in the query cache; only UI
   state (selection, mode, draft text, dialogs) lives here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, IconBtn, Modal, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useRefreshRepo } from "@/lib/hooks/core";
import {
  useProjectDoc,
  useProjectDocs,
  useRefreshProjectDocs,
  useSaveProjectDoc,
} from "@/lib/hooks/project-context";
import { defaultFolder, docsInFolder } from "../../_lib/helpers";
import { useStoredDraft } from "../../_lib/useStoredDraft";
import { useUnsavedGuard } from "../../_lib/useUnsavedGuard";
import { DocList } from "../DocList";
import { DocViewer } from "../DocViewer";
import { IndexFooter, useIndexAnnouncement } from "../IndexFooter";
import { NewDocDialog, type NewDocKind } from "../NewDocDialog";
import { UploadDialog } from "../UploadDialog";

type Dialog = NewDocKind | "upload" | null;

const SKELETON_ROWS = 6;

export function ProjectContextView({ repoId, repoName }: { repoId: string; repoName: string }) {
  const t = useTranslations("context.page");
  const list = useProjectDocs(repoId);
  const refresh = useRefreshProjectDocs(repoId);
  const refreshRepo = useRefreshRepo();
  const save = useSaveProjectDoc(repoId);

  const [selected, setSelected] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [conflict, setConflict] = React.useState(false);
  const [folder, setFolder] = React.useState("");
  const [dialog, setDialog] = React.useState<Dialog>(null);
  const [pending, setPending] = React.useState<{ run: () => void } | null>(null);
  const [announcement, setAnnouncement] = React.useState("");
  const markConflict = React.useCallback(() => setConflict(true), []);

  const doc = useProjectDoc(repoId, selected);
  const dirty = draft !== null && doc.data !== undefined && draft !== doc.data.content;
  useUnsavedGuard(dirty, t("unsaved.leave"));
  useIndexAnnouncement(list.data?.index, setAnnouncement);

  // A dirty draft is persisted so a repo switch (remount) cannot lose it.
  const stored = useStoredDraft(repoId, {
    doc: doc.data,
    text: draft,
    dirty,
    onRestore: ({ path, text }) => {
      setSelected(path);
      setEditing(true);
      setDraft(text);
      setAnnouncement(t("unsaved.restored", { path }));
    },
    onStale: markConflict,
  });

  /** Run `action` now, or after the user confirms discarding unsaved edits. */
  const guard = (action: () => void) => (dirty ? setPending({ run: action }) : action());

  const open = (path: string, edit = false, created: { content: string; version: string } | null = null) => {
    setSelected(path);
    setEditing(edit);
    setDraft(created?.content ?? null);
    setConflict(false);
    stored.clear();
    if (created) stored.begin(created.version);
  };

  const startEdit = () => {
    if (!doc.data) return;
    setEditing(true);
    if (draft !== null) return;
    setDraft(doc.data.content);
    stored.begin(doc.data.version);
  };

  const cancelEdit = () => {
    setEditing(false);
    setDraft(null);
    setConflict(false);
    stored.clear();
  };

  const saveDraft = () => {
    if (!doc.data || draft === null || save.isPending) return;
    save.mutate(
      { path: doc.data.path, content: draft, base_version: stored.baseVersion ?? doc.data.version },
      {
        onSuccess: (saved) => {
          cancelEdit();
          setAnnouncement(t("editor.saved", { path: saved.path }));
        },
        onError: (e) => {
          if (e instanceof ApiError && e.code === "doc_conflict") {
            setConflict(true);
            setAnnouncement(t("editor.conflictTitle"));
          } else {
            setAnnouncement(t("editor.saveFailed", { message: e instanceof Error ? e.message : String(e) }));
          }
        },
      },
    );
  };

  const reloadLatest = async () => {
    const latest = await doc.refetch();
    if (latest.data) {
      setDraft(latest.data.content);
      stored.clear();
      stored.begin(latest.data.version);
    }
    setConflict(false);
  };

  const copyMine = async () => {
    try {
      await navigator.clipboard.writeText(draft ?? "");
      setAnnouncement(t("editor.copied"));
    } catch {
      setAnnouncement(t("editor.copyFailed"));
    }
  };

  const startRefresh = () =>
    refresh.mutate(undefined, { onSuccess: () => setAnnouncement(t("refreshStarted")) });

  const data = list.data;
  const folders = data?.folders ?? [];
  const visible = data ? docsInFolder(data.docs, folder) : [];
  const dialogFolder = defaultFolder(folder, folders);
  const indexRunning = data?.index.state === "running";

  const toolbar = (
    <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>
      <IconBtn icon="FileText" label={t("newFile")} onClick={() => guard(() => setDialog("file"))} />
      <IconBtn icon="Folder" label={t("newFolder")} onClick={() => setDialog("folder")} />
      <IconBtn icon="Upload" label={t("upload")} onClick={() => setDialog("upload")} />
      <IconBtn
        icon="RefreshCw"
        label={refresh.isPending || indexRunning ? t("refreshing") : t("refresh")}
        onClick={refresh.isPending || indexRunning ? undefined : startRefresh}
      />
    </div>
  );

  let listBody: React.ReactNode;
  if (list.isLoading) {
    listBody = (
      <div aria-busy="true" aria-label={t("loading")} style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <Skeleton key={i} height={32} />
        ))}
      </div>
    );
  } else if (list.isError) {
    const notCloned = list.error instanceof ApiError && list.error.code === "repo_not_cloned";
    listBody = notCloned ? (
      <div>
        <ErrorState title={t("error.notClonedTitle")} body={t("error.notClonedBody")} />
        <div style={{ display: "flex", justifyContent: "center", paddingBottom: 24 }}>
          <Button
            kind="secondary"
            icon="RefreshCw"
            disabled={refreshRepo.isPending}
            loading={refreshRepo.isPending}
            onClick={() => refreshRepo.mutate(repoId, { onSuccess: () => list.refetch() })}
          >
            {t("refreshRepo")}
          </Button>
        </div>
      </div>
    ) : (
      <ErrorState
        title={t("error.title")}
        body={list.error instanceof Error ? list.error.message : undefined}
        onRetry={() => list.refetch()}
      />
    );
  } else if (data && data.docs.length === 0) {
    listBody = (
      <EmptyState
        icon="FileText"
        title={t("empty.title")}
        body={t("empty.body", { globs: data.globs.join(", ") })}
      />
    );
  } else {
    listBody = visible.length ? (
      <DocList docs={visible} selectedPath={selected} onSelect={(path) => guard(() => open(path))} />
    ) : (
      <div style={{ padding: 16, fontSize: 13, color: "var(--text-muted)" }}>{t("noMatches")}</div>
    );
  }

  const showToolbar = !list.isLoading && !(list.isError);

  return (
    <div style={{ maxWidth: 1240, margin: "0 auto", padding: "28px 32px 48px" }}>
      <header style={{ marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: "var(--text-primary)" }}>
          {t("title")}
          {repoName && <span style={{ color: "var(--accent-text)" }}> · {repoName}</span>}
        </h1>
        <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--text-secondary)" }}>{t("subtitle")}</p>
      </header>

      <div role="status" aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {announcement}
      </div>

      {stored.restored && dirty && (
        <div role="note" style={{ marginBottom: 12, padding: "8px 12px", fontSize: 13, color: "var(--warn)", border: "1px solid var(--border)", borderRadius: 8 }}>
          {t("unsaved.restoredNotice", { path: stored.restored })}
        </div>
      )}

      <div style={{ display: "flex", gap: 20, alignItems: "stretch", minHeight: 480 }}>
        <nav
          aria-label={t("listLabel")}
          style={{
            width: 340,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            border: "1px solid var(--border)",
            borderRadius: 10,
            background: "var(--bg-surface)",
            overflow: "hidden",
          }}
        >
          {showToolbar && toolbar}
          {data && folders.length > 0 && (
            <div style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 8 }}>
              <label htmlFor="context-folder-filter" style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {t("folderFilter")}
              </label>
              <select
                id="context-folder-filter"
                className="mono"
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                style={{ flex: 1, minWidth: 0, fontSize: 12, padding: "4px 6px", background: "var(--bg-elevated)", color: "var(--text-primary)", border: "1px solid var(--border-strong)", borderRadius: 6 }}
              >
                <option value="">{t("allFolders")}</option>
                {folders.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>{listBody}</div>
          {data?.truncated && (
            <div style={{ padding: "8px 14px", fontSize: 12, color: "var(--warn)", borderTop: "1px solid var(--border)" }}>
              {t("truncated")}
            </div>
          )}
          {data && <IndexFooter index={data.index} />}
        </nav>

        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          {!selected ? (
            <div style={{ color: "var(--text-muted)", fontSize: 14, padding: 24 }}>{t("selectPrompt")}</div>
          ) : doc.isLoading ? (
            <div aria-busy="true" aria-label={t("loading")} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <Skeleton height={22} width="50%" />
              <Skeleton height={120} />
            </div>
          ) : doc.isError || !doc.data ? (
            <ErrorState title={t("doc.loadError")} body={doc.error instanceof Error ? doc.error.message : undefined} onRetry={() => doc.refetch()} />
          ) : (
            <DocViewer
              doc={doc.data}
              editing={editing}
              draft={draft ?? doc.data.content}
              saving={save.isPending}
              conflict={conflict}
              onEdit={startEdit}
              onPreview={() => setEditing(false)}
              onDraftChange={setDraft}
              onSave={saveDraft}
              onCancel={cancelEdit}
              onReloadLatest={reloadLatest}
              onCopy={copyMine}
            />
          )}
        </main>
      </div>

      {dialog === "file" || dialog === "folder" ? (
        <NewDocDialog
          repoId={repoId}
          kind={dialog}
          folders={folders}
          defaultFolder={dialogFolder}
          onClose={() => setDialog(null)}
          onFileCreated={(created) => {
            setDialog(null);
            open(created.path, true, created);
            setAnnouncement(t("dialog.created", { path: created.path }));
          }}
          onFolderCreated={(path) => {
            setDialog(null);
            setFolder(path);
            setAnnouncement(t("dialog.folderCreated", { path }));
          }}
        />
      ) : null}
      {dialog === "upload" && (
        <UploadDialog
          repoId={repoId}
          folders={folders}
          defaultFolder={dialogFolder}
          onClose={() => setDialog(null)}
          onUploaded={(created) => setAnnouncement(t("dialog.uploadSummary", { count: created }))}
        />
      )}
      {pending && (
        <Modal
          width={440}
          title={t("unsaved.title")}
          onClose={() => setPending(null)}
          footer={
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button kind="tertiary" onClick={() => setPending(null)}>
                {t("unsaved.keep")}
              </Button>
              <Button
                kind="danger"
                onClick={() => {
                  const next = pending;
                  setPending(null);
                  cancelEdit();
                  next.run();
                }}
              >
                {t("unsaved.discard")}
              </Button>
            </div>
          }
        >
          <div style={{ padding: "18px 24px", fontSize: 14, color: "var(--text-secondary)" }}>{t("unsaved.body")}</div>
        </Modal>
      )}
    </div>
  );
}
