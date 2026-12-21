/* UploadDialog — up to 20 `.md` files, one POST per file (plan A2). Each file is decoded
   locally as strict UTF-8 (plan A1) and gets its own result line; one rejected file never
   stops the others. */
import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { useCreateProjectDoc } from "@/lib/hooks/project-context";
import { MAX_UPLOAD_FILES } from "../../_lib/constants";
import { isMarkdownName, joinPath } from "../../_lib/helpers";
import { useReasonText } from "../../_lib/useReasonText";
import { FolderSelect } from "../FolderSelect";

type FileResult = { name: string; ok: boolean; text: string };

/** Strict UTF-8 decode; null when the bytes are not valid UTF-8. */
async function readUtf8(file: File): Promise<string | null> {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return null;
  }
}

export function UploadDialog({
  repoId,
  folders,
  defaultFolder,
  onClose,
  onUploaded,
}: {
  repoId: string;
  folders: string[];
  defaultFolder: string;
  onClose: () => void;
  /** Called once with the number of files created, after the run finished. */
  onUploaded: (created: number) => void;
}) {
  const t = useTranslations("context.page.dialog");
  const reasons = useTranslations("context.page.reasons");
  const reason = useReasonText();
  const createDoc = useCreateProjectDoc(repoId);
  const [folder, setFolder] = React.useState(defaultFolder);
  const [files, setFiles] = React.useState<File[]>([]);
  const [skipped, setSkipped] = React.useState(0);
  const [results, setResults] = React.useState<FileResult[]>([]);
  const [running, setRunning] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    setFiles(picked.slice(0, MAX_UPLOAD_FILES));
    setSkipped(Math.max(0, picked.length - MAX_UPLOAD_FILES));
    setResults([]);
    setDone(false);
    setError(null);
  };

  const start = async () => {
    if (running) return;
    if (files.length === 0) {
      setError(t("uploadNoFiles"));
      return;
    }
    setError(null);
    setRunning(true);
    const out: FileResult[] = [];
    for (const file of files) {
      let result: FileResult;
      if (!isMarkdownName(file.name)) {
        result = { name: file.name, ok: false, text: reasons("not_markdown") };
      } else {
        const content = await readUtf8(file);
        if (content === null) {
          result = { name: file.name, ok: false, text: reasons("invalid_doc_content") };
        } else {
          try {
            await createDoc.mutateAsync({ path: joinPath(folder, file.name), content });
            result = { name: file.name, ok: true, text: t("uploadOk") };
          } catch (err) {
            result = { name: file.name, ok: false, text: reason(err) };
          }
        }
      }
      out.push(result);
      setResults([...out]);
    }
    setRunning(false);
    setDone(true);
    onUploaded(out.filter((r) => r.ok).length);
  };

  return (
    <Modal
      width={520}
      title={t("uploadTitle")}
      subtitle={t("uploadHint", { max: MAX_UPLOAD_FILES })}
      onClose={running ? undefined : onClose}
    >
      <div style={{ padding: "20px 24px" }}>
        <FolderSelect value={folder} folders={folders} disabled={running || done} onChange={setFolder} />
        <label htmlFor="context-upload-files" style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 6 }}>
          {t("uploadChoose")}
        </label>
        <input
          id="context-upload-files"
          type="file"
          multiple
          accept=".md,text/markdown"
          disabled={running || done}
          onChange={onPick}
          style={{ fontSize: 13, marginBottom: 12, maxWidth: "100%" }}
        />
        {skipped > 0 && (
          <div style={{ fontSize: 12.5, color: "var(--warn)", marginBottom: 8 }}>
            {t("uploadTooMany", { max: MAX_UPLOAD_FILES, extra: skipped })}
          </div>
        )}
        {error && (
          <div role="alert" style={{ color: "var(--crit)", fontSize: 13, marginBottom: 8 }}>
            {error}
          </div>
        )}
        <ul role="status" aria-live="polite" style={{ listStyle: "none", margin: "0 0 14px", padding: 0, fontSize: 13 }}>
          {results.map((r) => (
            <li key={r.name} style={{ padding: "3px 0", color: r.ok ? "var(--text-primary)" : "var(--crit)" }}>
              <span className="mono">{r.name}</span>: {r.text}
            </li>
          ))}
        </ul>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button kind="tertiary" onClick={onClose} disabled={running}>
            {done ? t("uploadDone") : t("cancel")}
          </Button>
          {!done && (
            <Button kind="primary" onClick={start} disabled={running} loading={running}>
              {running ? t("uploading") : t("uploadStart")}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
