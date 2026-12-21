/* One collapsible tour section: text, diagram, files or commands. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Markdown } from "@devdigest/ui";
import type { OnboardingSection, OnboardingSectionKind } from "@devdigest/shared";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { SECTION_ICONS } from "../../_lib/constants";
import { diagramConnections } from "../../_lib/diagram-text";
import { CommandList } from "../CommandList";
import { FileList } from "../FileList";
import { s } from "./styles";

export function TourSection({
  kind,
  section,
  repoFullName,
  commitSha,
  expanded,
  onToggle,
  onCopyCommand,
}: {
  kind: OnboardingSectionKind;
  section: OnboardingSection;
  repoFullName: string | null;
  commitSha: string;
  expanded: boolean;
  onToggle: () => void;
  onCopyCommand: (command: string) => void;
}) {
  const t = useTranslations("onboarding");
  const I = Icon[SECTION_ICONS[kind]];
  const Chevron = expanded ? Icon.ChevronDown : Icon.ChevronRight;
  const items = section.items ?? [];
  // Links that no item already shows.
  const extraLinks = section.links.filter((link) => !items.some((i) => i.path === link.path));
  const files = { repoFullName, commitSha };

  const diagramLabel = () => {
    const connections = diagramConnections(section.diagram ?? "").map((c) =>
      c.label ? t("diagram.labelled", { ...c, label: c.label }) : t("diagram.connection", { from: c.from, to: c.to }),
    );
    return connections.length
      ? t("diagram.withConnections", { connections: connections.join("; ") })
      : t("diagram.generic");
  };

  return (
    <section id={kind} aria-labelledby={`${kind}-title`} style={s.card}>
      <h2 style={s.heading}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={`${kind}-body`}
          onClick={onToggle}
          style={s.toggle}
        >
          <span aria-hidden="true" style={s.tile}>
            <I size={17} />
          </span>
          <span id={`${kind}-title`} style={s.title}>
            {t(`sections.${kind}`)}
          </span>
          <Chevron size={16} aria-hidden="true" />
        </button>
      </h2>
      <div id={`${kind}-body`} hidden={!expanded}>
        <div style={s.body}>
          {section.unavailable_reason && <p style={s.note}>{section.unavailable_reason}</p>}
          {section.body && (
            <div style={s.text}>
              <Markdown plainLinks>{section.body}</Markdown>
            </div>
          )}
          {section.diagram && <MermaidDiagram chart={section.diagram} label={diagramLabel()} />}
          {items.length > 0 &&
            (kind === "run_locally" ? (
              <CommandList items={items} onCopy={onCopyCommand} />
            ) : (
              <FileList
                {...files}
                items={items}
                variant={
                  kind === "critical_paths" ? "open" : kind === "reading_path" ? "numbered" : "plain"
                }
              />
            ))}
          {extraLinks.length > 0 && (
            <FileList
              {...files}
              variant="plain"
              items={extraLinks.map((link) => ({ path: link.path, command: null, text: "" }))}
            />
          )}
          {section.omitted_count > 0 && (
            <p style={s.note}>{t("omitted", { count: section.omitted_count })}</p>
          )}
        </div>
      </div>
    </section>
  );
}
