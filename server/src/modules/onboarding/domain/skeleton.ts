/**
 * The tour built from facts only (SPEC-06 AC-11, AC-14). An AI tour starts from
 * the same five sections, so lists, order and commands always come from here.
 */
import type { OnboardingItem, OnboardingSection, OnboardingSectionKind } from '@devdigest/shared';
import type { OnboardingFacts } from '../../repo-intel/index.js';
import { buildFirstTasks } from './first-tasks.js';
import { MAX_CRITICAL_PATHS, MAX_READING_PATH } from './limits.js';
import { cleanBody } from './model-text.js';
import { buildRunCommands } from './run-commands.js';

const TITLES: Record<OnboardingSectionKind, string> = {
  architecture: 'Architecture overview',
  critical_paths: 'Critical paths',
  run_locally: 'How to run locally',
  reading_path: 'Guided reading path',
  first_tasks: 'First tasks',
};

/** How many folders and routes the facts summary lists before "and N more". */
const SUMMARY_LIMIT = 30;

function listed(title: string, lines: string[]): string | null {
  if (lines.length === 0) return null;
  const rest = lines.length - SUMMARY_LIMIT;
  const shown = lines.slice(0, SUMMARY_LIMIT);
  if (rest > 0) shown.push(`and ${rest} more`);
  return `**${title}**\n\n${shown.map((line) => `- ${line}`).join('\n')}`;
}

function architectureSummary(facts: OnboardingFacts): string {
  const { stack, structure, routes } = facts;
  const stackLines = [
    ...(stack.languages.length ? [`Languages: ${stack.languages.join(', ')}`] : []),
    ...(stack.frameworks.length ? [`Frameworks: ${stack.frameworks.join(', ')}`] : []),
    ...(stack.packageManagers.length
      ? [`Package managers: ${stack.packageManagers.join(', ')}`]
      : []),
  ];
  const blocks = [
    listed('Stack', stackLines),
    listed(
      'Folders',
      structure.map(
        (s) => `${s.path} (${s.sourceFiles} source ${s.sourceFiles === 1 ? 'file' : 'files'})`,
      ),
    ),
    listed(
      'HTTP routes',
      routes.map((r) => `${r.route} (${r.file})`),
    ),
  ];
  return cleanBody(blocks.filter(Boolean).join('\n\n'), { inlineCode: true });
}

/** Why a list that needs the index is empty. */
function indexReason(facts: OnboardingFacts, whenUsable: string): string {
  if (!facts.index.hasTsJsFiles) {
    return 'The code index covers only TypeScript and JavaScript, and this repository has neither.';
  }
  return facts.index.usable ? whenUsable : 'This list needs a usable code index.';
}

function section(
  kind: OnboardingSectionKind,
  items: OnboardingItem[],
  extra: { body?: string; omitted?: number; unavailable: string | null },
): OnboardingSection {
  return {
    kind,
    title: TITLES[kind],
    body: extra.body ?? '',
    diagram: null,
    links: [],
    items,
    unavailable_reason: extra.unavailable,
    omitted_count: extra.omitted ?? 0,
  };
}

const fileItem = (path: string, text: string): OnboardingItem => ({ path, command: null, text });

/** Five sections in contract order. */
export function buildSkeleton(facts: OnboardingFacts): OnboardingSection[] {
  const summary = architectureSummary(facts);
  const critical = facts.criticalPaths
    .slice(0, MAX_CRITICAL_PATHS)
    .map((c) => fileItem(c.path, c.reason));
  const run = buildRunCommands(facts.packages);
  const commands: OnboardingItem[] = run.commands.map((c) => ({
    path: null,
    command: c.command,
    text: c.comment,
  }));
  const reading = facts.rankedFiles.slice(0, MAX_READING_PATH).map((f) => fileItem(f.path, ''));
  const first = buildFirstTasks(facts);
  const tasks = first.tasks.map((t) => fileItem(t.path, t.text));

  return [
    section('architecture', [], {
      body: summary,
      unavailable: summary ? null : 'No source files or package manifests were found.',
    }),
    section('critical_paths', critical, {
      omitted: facts.criticalPaths.length - critical.length,
      unavailable: critical.length
        ? null
        : indexReason(
            facts,
            'No indexed file is an entry point, is imported by another file or serves an HTTP route.',
          ),
    }),
    section('run_locally', commands, {
      omitted: run.omitted,
      unavailable: commands.length
        ? null
        : 'No run command could be derived from the manifests of this repository.',
    }),
    section('reading_path', reading, {
      omitted: facts.rankedFiles.length - reading.length,
      unavailable: reading.length
        ? null
        : indexReason(
            facts,
            'The index holds only tests, type declarations, configuration files and migrations.',
          ),
    }),
    section('first_tasks', tasks, {
      omitted: first.omitted,
      unavailable: tasks.length
        ? null
        : facts.index.usable
          ? 'No untested files and no TODO or FIXME comments were found.'
          : 'No TODO or FIXME comments were found, and untested files need a usable code index.',
    }),
  ];
}
