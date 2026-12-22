/* NewDocDialog — "New file" and "New folder". The folder defaults to the list header's
   folder; the create button is disabled while the request runs (NFR-8). */
import React from "react";
import { useTranslations } from "next-intl";
import type { ProjectDocContent } from "@devdigest/shared";
import { Button, FormField, Modal, TextInput } from "@devdigest/ui";
import { useCreateProjectDoc, useCreateProjectFolder } from "@/lib/hooks/project-context";
import { joinPath } from "../../_lib/helpers";
import { useReasonText } from "../../_lib/useReasonText";
import { FolderSelect } from "../FolderSelect";

export type NewDocKind = "file" | "folder";

export function NewDocDialog({
  repoId,
  kind,
  folders,
  defaultFolder,
  onClose,
  onFileCreated,
  onFolderCreated,
}: {
  repoId: string;
  kind: NewDocKind;
  folders: string[];
  defaultFolder: string;
  onClose: () => void;
  onFileCreated: (doc: ProjectDocContent) => void;
  onFolderCreated: (path: string) => void;
}) {
  const t = useTranslations("context.page.dialog");
  const reason = useReasonText();
  const createDoc = useCreateProjectDoc(repoId);
  const createFolder = useCreateProjectFolder(repoId);
  const [folder, setFolder] = React.useState(defaultFolder);
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const pending = createDoc.isPending || createFolder.isPending;
  const isFile = kind === "file";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) {
      setError(t("nameRequired"));
      return;
    }
    setError(null);
    const path = joinPath(folder, name);
    if (isFile) {
      createDoc.mutate({ path, content: "" }, { onSuccess: onFileCreated, onError: (err) => setError(reason(err)) });
    } else {
      createFolder.mutate({ path }, { onSuccess: (r) => onFolderCreated(r.path), onError: (err) => setError(reason(err)) });
    }
  };

  return (
    <Modal
      width={460}
      title={isFile ? t("fileTitle") : t("folderTitle")}
      onClose={pending ? undefined : onClose}
    >
      <form onSubmit={submit} style={{ padding: "20px 24px" }}>
        <FolderSelect value={folder} folders={folders} disabled={pending} onChange={setFolder} />
        <FormField label={isFile ? t("fileName") : t("folderName")} hint={isFile ? t("fileHint") : t("folderHint")}>
          <TextInput
            value={name}
            onChange={setName}
            mono
            autoFocus
            disabled={pending}
            aria-label={isFile ? t("fileName") : t("folderName")}
          />
        </FormField>
        {error && (
          <div role="alert" style={{ color: "var(--crit)", fontSize: 13, marginBottom: 12 }}>
            {error}
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" kind="tertiary" onClick={onClose} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button type="submit" kind="primary" disabled={pending} loading={pending}>
            {pending ? t("creating") : isFile ? t("fileCreate") : t("folderCreate")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
