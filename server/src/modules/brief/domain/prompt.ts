/**
 * The user message of the brief's model call: every fact wrapped as untrusted
 * data (NFR-5), cut in the spec's six-step order until it fits the budget. Only
 * the title, the intent and the blast radius summary are never cut.
 */
import { wrapUntrusted } from '@devdigest/reviewer-core';
import type { PrIntent } from '@devdigest/shared';
import {
  NOTHING_CUT,
  type BriefFacts,
  type CallerLocation,
  type CutReport,
  type DocFact,
  type FileFact,
} from './input.js';
import { PROTECTED_FILES, clip } from './limits.js';

export type BriefSectionSource =
  | 'pr_metadata'
  | 'pr_author'
  | 'linked_issue'
  | 'derived'
  | 'repo_index'
  | 'changed_files'
  | 'spec';

/** One part of the message, described for the prompt log. */
export interface BriefSection {
  name: string;
  source: BriefSectionSource;
  text: string;
}

export interface BriefPrompt {
  user: string;
  sections: BriefSection[];
  cut: CutReport;
  /** Tokens of the message alone. */
  tokens: number;
  /** The never-cut facts alone exceed the budget (A2). */
  overBudget: boolean;
}

/** What is still in the message. */
interface Kept {
  description: string;
  issue: boolean;
  callers: number;
  files: number;
  docs: number;
}

const oneLine = (text: string): string => text.replace(/[\r\n]+/g, ' ');

const callerLine = (c: CallerLocation): string => `${oneLine(c.file)}:${c.line}`;

function fileLine(f: FileFact): string {
  const lines = f.ranges.length
    ? `lines ${f.ranges.map((r) => `${r.start}-${r.end}`).join(', ')}`
    : 'no line ranges';
  return `${oneLine(f.path)} | ${f.role} | +${f.additions} -${f.deletions} | ${lines}`;
}

function intentText(intent: PrIntent): string {
  const list = (items: string[]) => items.map((i) => `- ${i}`).join('\n');
  return [
    `Summary: ${intent.summary}`,
    `In scope:\n${list(intent.in_scope)}`,
    `Out of scope:\n${list(intent.out_of_scope)}`,
    `Risk areas:\n${list(intent.risk_areas)}`,
    `Confidence: ${intent.confidence}`,
    `Outdated: ${intent.stale ? 'yes' : 'no'}`,
  ].join('\n');
}

const docBlock = (doc: DocFact): string => wrapUntrusted(`spec:${oneLine(doc.path)}`, doc.content);
const issueBlock = (ref: string, text: string): string =>
  wrapUntrusted('linked-issue', `${ref}\n${text}`);
const descriptionBlock = (text: string): string => wrapUntrusted('pr-description', text);

function sectionsOf(facts: BriefFacts, kept: Kept): { heading: string; parts: BriefSection[] }[] {
  const part = (name: string, source: BriefSectionSource, text: string): BriefSection => ({
    name,
    source,
    text,
  });
  const { issue, intent, blast } = facts;
  const callers = blast.callers.slice(0, kept.callers);
  const files = facts.files.slice(0, kept.files);
  const docs = facts.docs.readable.slice(0, kept.docs);

  return [
    {
      heading: 'Pull request',
      parts: [
        part('pr_title', 'pr_metadata', wrapUntrusted('pr-title', `#${facts.number} ${facts.title}`)),
      ],
    },
    {
      heading: 'PR description',
      parts: kept.description
        ? [part('pr_description', 'pr_author', descriptionBlock(kept.description))]
        : [],
    },
    {
      heading: 'Linked issue',
      parts:
        kept.issue && issue?.status === 'read'
          ? [part('linked_issue', 'linked_issue', issueBlock(issue.ref, issue.text))]
          : [],
    },
    {
      heading: 'Intent',
      parts:
        intent && intent !== 'unreadable'
          ? [part('intent', 'derived', wrapUntrusted('intent', intentText(intent)))]
          : [],
    },
    {
      heading: 'Blast radius',
      parts: [
        ...(blast.summary !== null
          ? [part('blast_summary', 'repo_index', wrapUntrusted('blast-summary', blast.summary))]
          : []),
        ...(callers.length
          ? [
              part(
                'callers',
                'repo_index',
                wrapUntrusted('callers', callers.map(callerLine).join('\n')),
              ),
            ]
          : []),
      ],
    },
    {
      heading: 'Changed files (path | role | lines added and removed | changed line ranges)',
      parts: files.length
        ? [part('files', 'changed_files', wrapUntrusted('files', files.map(fileLine).join('\n')))]
        : [],
    },
    { heading: 'Project documents', parts: docs.map((d) => part('specs', 'spec', docBlock(d))) },
  ];
}

function render(facts: BriefFacts, kept: Kept): string {
  return sectionsOf(facts, kept)
    .filter((s) => s.parts.length > 0)
    .map((s) => `## ${s.heading}\n${s.parts.map((p) => p.text).join('\n\n')}`)
    .join('\n\n');
}

/** The message, at most `budget` tokens by `count` unless the never-cut facts exceed it. */
export function buildBriefPrompt(
  facts: BriefFacts,
  budget: number,
  count: (text: string) => number,
): BriefPrompt {
  const issue = facts.issue?.status === 'read' ? facts.issue : null;
  const kept: Kept = {
    description: facts.description.text,
    issue: issue !== null,
    callers: facts.blast.callers.length,
    files: facts.files.length,
    docs: facts.docs.readable.length,
  };

  // Each cuttable item is counted once.
  const callerCosts = facts.blast.callers.map((c) => count(`${callerLine(c)}\n`));
  const fileCosts = facts.files.map((f) => count(`${fileLine(f)}\n`));
  const docCosts = facts.docs.readable.map((d) => count(`${docBlock(d)}\n\n`));
  const issueCost = issue ? count(`${issueBlock(issue.ref, issue.text)}\n\n`) : 0;
  const total = (costs: number[]) => costs.reduce((n, c) => n + c, 0);
  const fixed = render(facts, { description: '', issue: false, callers: 0, files: 0, docs: 0 });
  let size =
    count(fixed) +
    total(callerCosts) +
    total(fileCosts) +
    total(docCosts) +
    issueCost +
    (kept.description ? count(descriptionBlock(kept.description)) : 0);

  /** Cuts in the spec's order until the estimated excess is covered. */
  const cut = (excess: number): boolean => {
    const before = JSON.stringify(kept);
    let left = excess;
    while (left > 0 && kept.callers > 0) left -= callerCosts[--kept.callers]!;
    while (left > 0 && kept.files > PROTECTED_FILES) left -= fileCosts[--kept.files]!;
    while (left > 0 && kept.docs > 0) left -= docCosts[--kept.docs]!;
    if (left > 0 && kept.issue) {
      kept.issue = false;
      left -= issueCost;
    }
    while (left > 0 && kept.files > 0) left -= fileCosts[--kept.files]!;
    if (left > 0 && kept.description) {
      const length = kept.description.length;
      const tokens = count(descriptionBlock(kept.description));
      const drop = Math.max(1, Math.ceil((left * length) / Math.max(1, tokens)));
      kept.description = clip(kept.description, length - drop);
    }
    return JSON.stringify(kept) !== before;
  };

  // One full count at the end; cut again only if the estimate fell short.
  cut(size - budget);
  let user = render(facts, kept);
  size = count(user);
  while (size > budget && cut(size - budget)) {
    user = render(facts, kept);
    size = count(user);
  }

  const description = facts.description.text;
  const report: CutReport = {
    ...NOTHING_CUT,
    callers: facts.blast.callers.length - kept.callers,
    files: facts.files.length - kept.files,
    docs: facts.docs.readable.slice(kept.docs).map((d) => d.path),
    issue: issue !== null && !kept.issue,
    description:
      kept.description === description ? 'none' : kept.description ? 'partial' : 'all',
  };

  return {
    user,
    sections: sectionsOf(facts, kept).flatMap((s) => s.parts),
    cut: report,
    tokens: size,
    overBudget: size > budget,
  };
}
