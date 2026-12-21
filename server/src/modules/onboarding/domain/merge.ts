/**
 * Adds the model's texts to the fact sections (SPEC-06 AC-9). The model can only
 * write texts: lists, order, commands and file links come from the facts, and a
 * ref that is not in them is dropped.
 */
import type { OnboardingItem, OnboardingLink, OnboardingSection } from '@devdigest/shared';
import type { OnboardingFacts } from '../../repo-intel/index.js';
import { buildDiagram, type DiagramData } from './diagram.js';
import { MAX_ITEM_TEXT_CHARS, MAX_LINKS, truncate } from './limits.js';
import { cleanBody, plainText } from './model-text.js';

export interface ModelNote {
  /** A file path, a command ref (`C1`) or a task ref (`T1`) from the prompt. */
  ref: string;
  text: string;
}

export interface ModelSection {
  body: string;
  notes: ModelNote[];
}

export interface ModelAnswer {
  architecture: { body: string; links: ModelNote[]; diagram: DiagramData | null };
  critical_paths: ModelSection;
  run_locally: ModelSection;
  reading_path: ModelSection;
  first_tasks: ModelSection;
}

export const commandRef = (index: number): string => `C${index + 1}`;
export const taskRef = (index: number): string => `T${index + 1}`;

function knownPaths(facts: OnboardingFacts): Set<string> {
  return new Set([
    ...facts.rankedFiles.map((f) => f.path),
    ...facts.criticalPaths.map((c) => c.path),
    ...facts.routes.map((r) => r.file),
    ...facts.todos.items.map((t) => t.path),
  ]);
}

function links(notes: ModelNote[], facts: OnboardingFacts): OnboardingLink[] {
  const known = knownPaths(facts);
  const out = new Map<string, OnboardingLink>();
  for (const { ref, text } of notes) {
    if (out.size === MAX_LINKS) break;
    if (!known.has(ref) || out.has(ref)) continue;
    out.set(ref, { path: ref, label: plainText(text) || ref });
  }
  return [...out.values()];
}

/** The computed reason or comment stays; the model's note is added to it. */
function annotate(
  items: OnboardingItem[],
  notes: ModelNote[],
  refOf: (item: OnboardingItem, index: number) => string | null,
): OnboardingItem[] {
  const byRef = new Map(notes.map((n) => [n.ref, n.text]));
  return items.map((item, index) => {
    const ref = refOf(item, index);
    const note = plainText((ref === null ? undefined : byRef.get(ref)) ?? '');
    if (!note) return item;
    const text = item.text ? `${item.text} — ${note}` : note;
    return { ...item, text: truncate(text, MAX_ITEM_TEXT_CHARS) };
  });
}

export function mergeModelAnswer(
  sections: OnboardingSection[],
  facts: OnboardingFacts,
  answer: ModelAnswer,
): OnboardingSection[] {
  return sections.map((section) => {
    // A section without facts stays unavailable: the model has nothing to add.
    if (section.unavailable_reason) return section;
    const items = section.items ?? [];
    const body = (text: string, inlineCode = true) =>
      cleanBody(text, { inlineCode }) || section.body;

    switch (section.kind) {
      case 'architecture':
        return {
          ...section,
          body: body(answer.architecture.body),
          diagram: buildDiagram(answer.architecture.diagram),
          links: links(answer.architecture.links, facts),
        };
      case 'critical_paths':
        return {
          ...section,
          body: body(answer.critical_paths.body),
          items: annotate(items, answer.critical_paths.notes, (item) => item.path),
        };
      case 'reading_path':
        return {
          ...section,
          body: body(answer.reading_path.body),
          items: annotate(items, answer.reading_path.notes, (item) => item.path),
        };
      case 'run_locally':
        return {
          ...section,
          // No inline code here: the only copyable commands are the computed ones.
          body: body(answer.run_locally.body, false),
          items: annotate(items, answer.run_locally.notes, (_, i) => commandRef(i)),
        };
      case 'first_tasks':
        return {
          ...section,
          body: body(answer.first_tasks.body),
          items: annotate(items, answer.first_tasks.notes, (_, i) => taskRef(i)),
        };
      default:
        return section;
    }
  });
}
