/**
 * Grounding of the model answer (SPEC-08 "Grounding rules"): only files and
 * lines of the complete PR and blast radius survive, then the NFR-7 limits apply.
 */
import type { ReviewFocusItem, Risk } from '@devdigest/shared';
import type { CallerLocation } from './input.js';
import {
  MAX_EXPLANATION_CHARS,
  MAX_REASON_CHARS,
  MAX_REVIEW_FOCUS,
  MAX_RISKS,
  MAX_SUMMARY_CHARS,
  MAX_TITLE_CHARS,
  clip,
} from './limits.js';
import type { LineRange } from './ranges.js';

/** What the model returns: the contract's shapes without any limit. */
export interface BriefAnswer {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
}

/** Items of the answer that were left out. */
export interface DroppedCounts {
  risks: number;
  file_refs: number;
  review_focus: number;
}

export interface GroundedBrief extends BriefAnswer {
  dropped: DroppedCounts;
}

const LINE_SUFFIX = /:\d+(-\d+)?$/;

/** The known file a path names, or null. */
function knownFile(path: string, known: ReadonlySet<string>): string | null {
  if (known.has(path)) return path;
  const bare = path.replace(LINE_SUFFIX, '');
  return known.has(bare) ? bare : null;
}

/** The line itself when inside a range, else the nearest end of one; the lower on a tie (A6). */
function nearestLine(line: number, ranges: readonly LineRange[]): number {
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  for (const { start, end } of ranges) {
    const candidate = Math.min(Math.max(line, start), end);
    const gap = Math.abs(candidate - line);
    if (gap < distance || (gap === distance && candidate < best)) {
      best = candidate;
      distance = gap;
    }
  }
  return best;
}

export function groundBrief(
  answer: BriefAnswer,
  files: readonly { path: string; ranges: readonly LineRange[] }[],
  callers: readonly CallerLocation[],
): GroundedBrief {
  const ranges = new Map<string, LineRange[]>(files.map((f) => [f.path, [...f.ranges]]));
  for (const { file, line } of callers) {
    const at = Math.max(1, line);
    const list = ranges.get(file) ?? [];
    list.push({ start: at, end: at });
    ranges.set(file, list);
  }
  const known = new Set(ranges.keys());
  const dropped: DroppedCounts = { risks: 0, file_refs: 0, review_focus: 0 };

  const risks: Risk[] = [];
  for (const risk of answer.risks) {
    const refs = [
      ...new Set(
        risk.file_refs
          .map((ref) => knownFile(ref, known))
          .filter((ref): ref is string => ref !== null),
      ),
    ];
    dropped.file_refs += risk.file_refs.length - refs.length;
    if (refs.length === 0 || risks.length >= MAX_RISKS) {
      dropped.risks += 1;
      continue;
    }
    risks.push({
      kind: clip(risk.kind, MAX_TITLE_CHARS),
      title: clip(risk.title, MAX_TITLE_CHARS),
      explanation: clip(risk.explanation, MAX_EXPLANATION_CHARS),
      severity: risk.severity,
      file_refs: refs,
    });
  }

  const review_focus: ReviewFocusItem[] = [];
  const seen = new Set<string>();
  for (const item of answer.review_focus) {
    const file = knownFile(item.file, known);
    const lines = file === null ? [] : (ranges.get(file) ?? []);
    const line = lines.length ? nearestLine(item.line, lines) : null;
    const key = `${file}\u0000${line}`;
    if (file === null || line === null || seen.has(key) || review_focus.length >= MAX_REVIEW_FOCUS) {
      dropped.review_focus += 1;
      continue;
    }
    seen.add(key);
    review_focus.push({ file, line, reason: clip(item.reason, MAX_REASON_CHARS) });
  }

  return { summary: clip(answer.summary, MAX_SUMMARY_CHARS), risks, review_focus, dropped };
}
