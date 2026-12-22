/**
 * The facts behind a brief (SPEC-08 "Model input") with their per-fact limits,
 * and the `inputs` list saying how complete each one was (AC-9). Pure.
 */
import type {
  BlastRadiusResponse,
  BriefInput,
  PrIntent,
  SmartDiffRole,
} from '@devdigest/shared';
import {
  COMMIT_LIST_LIMIT,
  MAX_DESCRIPTION_CHARS,
  MAX_INPUT_CALLERS,
  MAX_ISSUE_CHARS,
  clip,
} from './limits.js';
import { changedRanges, type LineRange } from './ranges.js';

export interface RepoName {
  owner: string;
  name: string;
}

/** Structural subset of a link found in a PR description. */
export type DescriptionLink =
  | { type: 'issue'; kind: 'linked_issue' | 'linked_pr'; repo?: RepoName; number: number }
  | { type: 'file' | 'unsupported' };

export type IssueRef =
  | { own: true; number: number; label: string }
  | { own: false; label: string };

/**
 * The first issue the description refers to in the PR's own repo (A3). With only
 * references to other repos, the first of those is reported, never read.
 */
export function pickIssueRef(
  links: readonly DescriptionLink[],
  repo: RepoName,
  prNumber: number,
): IssueRef | null {
  let foreign: IssueRef | null = null;
  for (const link of links) {
    if (link.type !== 'issue' || link.kind !== 'linked_issue') continue;
    const target = link.repo ?? repo;
    const label = `${target.owner}/${target.name}#${link.number}`;
    const own =
      target.owner.toLowerCase() === repo.owner.toLowerCase() &&
      target.name.toLowerCase() === repo.name.toLowerCase();
    if (!own) foreign ??= { own: false, label };
    else if (link.number !== prNumber) return { own: true, number: link.number, label };
  }
  return foreign;
}

export interface FileFact {
  path: string;
  role: SmartDiffRole;
  additions: number;
  deletions: number;
  ranges: LineRange[];
}

export interface CallerLocation {
  file: string;
  line: number;
}

export interface DocFact {
  path: string;
  content: string;
}

export type IssueFact =
  | { ref: string; status: 'read'; text: string; shortened: boolean }
  | { ref: string; status: 'unreadable' };

export interface BriefSources {
  number: number;
  title: string;
  body: string | null;
  headSha: string;
  /** Whether GitHub or the local store supplied the PR. */
  source: 'github' | 'stored';
  /** Changed files of the PR, which may be more than `files` holds. */
  filesCount: number;
  files: readonly {
    path: string;
    role: SmartDiffRole;
    additions: number;
    deletions: number;
    patch?: string | null;
  }[];
  commits: readonly { sha: string }[];
  /** Null = the description refers to no issue. */
  issue: { ref: string; title: string; body: string } | { ref: string; unreadable: true } | null;
  intent: PrIntent | null | 'unreadable';
  /** Null = it could not be read. */
  blast: BlastRadiusResponse | null;
  docs: readonly { path: string; status: string; content: string }[] | 'unreadable';
}

export interface BriefFacts {
  number: number;
  title: string;
  description: { text: string; shortened: boolean };
  issue: IssueFact | null;
  intent: PrIntent | null | 'unreadable';
  blast: {
    state: 'complete' | 'incomplete' | 'missing';
    summary: string | null;
    /** Caller locations offered to the model. */
    callers: CallerLocation[];
    /** Every caller location, for grounding. */
    allCallers: CallerLocation[];
  };
  /** Most changed lines first. */
  files: FileFact[];
  filesGap: 'outdated' | 'unreadable' | null;
  docs: { readable: DocFact[]; unreadable: string[]; lookupFailed: boolean };
}

/** What did not fit the token budget. */
export interface CutReport {
  callers: number;
  files: number;
  docs: string[];
  issue: boolean;
  description: 'none' | 'partial' | 'all';
}

export const NOTHING_CUT: CutReport = {
  callers: 0,
  files: 0,
  docs: [],
  issue: false,
  description: 'none',
};

function callerLocations(blast: BlastRadiusResponse | null): CallerLocation[] {
  const seen = new Map<string, CallerLocation>();
  for (const impact of blast?.downstream ?? []) {
    for (const { file, line } of impact.callers) seen.set(`${file}\u0000${line}`, { file, line });
  }
  return [...seen.values()];
}

function blastState(blast: BlastRadiusResponse | null): BriefFacts['blast']['state'] {
  if (!blast) return 'missing';
  if (!blast.degraded) return 'complete';
  return blast.changed_symbols.length === 0 && blast.downstream.length === 0
    ? 'missing'
    : 'incomplete';
}

/** Stored files may be older than the head commit, or fewer than the PR has (A12). */
function filesGap(s: BriefSources): BriefFacts['filesGap'] {
  const behind =
    s.source === 'stored' &&
    s.commits.length < COMMIT_LIST_LIMIT &&
    !s.commits.some((c) => c.sha === s.headSha);
  if (behind) return 'outdated';
  return s.filesCount > s.files.length ? 'unreadable' : null;
}

function issueFact(issue: BriefSources['issue']): IssueFact | null {
  if (!issue) return null;
  if ('unreadable' in issue) return { ref: issue.ref, status: 'unreadable' };
  const full = `${issue.title}\n\n${issue.body}`.trim();
  const text = clip(full, MAX_ISSUE_CHARS);
  return { ref: issue.ref, status: 'read', text, shortened: text.length < full.length };
}

export function collectFacts(s: BriefSources): BriefFacts {
  const body = s.body?.trim() ?? '';
  const description = clip(body, MAX_DESCRIPTION_CHARS);
  const state = blastState(s.blast);
  const allCallers = callerLocations(s.blast);
  const docs = s.docs === 'unreadable' ? [] : s.docs;

  return {
    number: s.number,
    title: s.title,
    description: { text: description, shortened: description.length < body.length },
    issue: issueFact(s.issue),
    intent: s.intent,
    blast: {
      state,
      summary: state === 'missing' ? null : (s.blast?.summary ?? null),
      callers: allCallers.slice(0, MAX_INPUT_CALLERS),
      allCallers,
    },
    files: s.files
      .map((f) => ({
        path: f.path,
        role: f.role,
        additions: f.additions,
        deletions: f.deletions,
        ranges: changedRanges(f.patch),
      }))
      .sort(
        (a, b) =>
          b.additions + b.deletions - (a.additions + a.deletions) || (a.path < b.path ? -1 : 1),
      ),
    filesGap: filesGap(s),
    docs: {
      readable: docs
        .filter((d) => d.status === 'included')
        .map((d) => ({ path: d.path, content: d.content })),
      unreadable: docs.filter((d) => d.status !== 'included').map((d) => d.path),
      lookupFailed: s.docs === 'unreadable',
    },
  };
}

type Name = BriefInput['input'];
type Reason = BriefInput['reason'];

function entry(
  input: Name,
  status: BriefInput['status'],
  reason: Reason,
  refs: string[] = [],
  omitted: string[] = [],
): BriefInput {
  return { input, status, reason, refs, omitted_refs: omitted };
}

function describeDescription({ description }: BriefFacts, cut: CutReport): BriefInput {
  if (!description.text) return entry('description', 'missing', 'empty');
  if (cut.description === 'all') return entry('description', 'missing', 'over_budget');
  if (cut.description === 'partial' || description.shortened) {
    return entry('description', 'partial', 'over_budget');
  }
  return entry('description', 'included', null);
}

function describeIssue(issue: IssueFact, cut: CutReport): BriefInput {
  if (issue.status === 'unreadable') {
    return entry('linked_issue', 'missing', 'unreadable', [], [issue.ref]);
  }
  if (cut.issue) return entry('linked_issue', 'missing', 'over_budget', [], [issue.ref]);
  return issue.shortened
    ? entry('linked_issue', 'partial', 'over_budget', [issue.ref])
    : entry('linked_issue', 'included', null, [issue.ref]);
}

function describeIntent({ intent }: BriefFacts): BriefInput {
  if (intent === 'unreadable') return entry('intent', 'missing', 'unreadable');
  if (!intent) return entry('intent', 'missing', 'not_generated');
  return intent.stale
    ? entry('intent', 'partial', 'outdated')
    : entry('intent', 'included', null);
}

function describeBlast({ blast }: BriefFacts, cut: CutReport): BriefInput {
  if (blast.state === 'missing') return entry('blast_radius', 'missing', 'index_incomplete');
  if (blast.state === 'incomplete') return entry('blast_radius', 'partial', 'index_incomplete');
  // Cut callers still leave the summary, so this is never `missing` (A11).
  return cut.callers > 0 || blast.allCallers.length > blast.callers.length
    ? entry('blast_radius', 'partial', 'over_budget')
    : entry('blast_radius', 'included', null);
}

function describeFiles({ files, filesGap }: BriefFacts, cut: CutReport): BriefInput {
  if (filesGap) return entry('diff_stats', 'partial', filesGap);
  if (cut.files === 0) return entry('diff_stats', 'included', null);
  return entry('diff_stats', cut.files >= files.length ? 'missing' : 'partial', 'over_budget');
}

function describeDocs({ docs }: BriefFacts, cut: CutReport): BriefInput {
  if (docs.lookupFailed) return entry('specs', 'missing', 'unreadable');
  if (docs.readable.length === 0 && docs.unreadable.length === 0) {
    return entry('specs', 'missing', 'none_attached');
  }
  const used = docs.readable.map((d) => d.path).filter((path) => !cut.docs.includes(path));
  const omitted = [...docs.readable.map((d) => d.path).filter((p) => cut.docs.includes(p))];
  omitted.push(...docs.unreadable);
  if (omitted.length === 0) return entry('specs', 'included', null, used);
  if (docs.unreadable.length === 0) {
    // Stays `partial` even when no document fits (EC-5).
    return entry('specs', 'partial', 'over_budget', used, omitted);
  }
  const status = docs.readable.length === 0 ? 'missing' : 'partial';
  return entry('specs', status, 'unreadable', used, omitted);
}

/** One entry per fact; `linked_issue` only when the description refers to one. */
export function describeInputs(facts: BriefFacts, cut: CutReport): BriefInput[] {
  return [
    describeDescription(facts, cut),
    ...(facts.issue ? [describeIssue(facts.issue, cut)] : []),
    describeIntent(facts),
    describeBlast(facts, cut),
    describeFiles(facts, cut),
    describeDocs(facts, cut),
  ];
}
