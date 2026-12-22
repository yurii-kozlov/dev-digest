/**
 * The user message of the tour's model call: the facts, every piece of repo text
 * wrapped as untrusted data (NFR-6), cut until it fits the token budget (NFR-2).
 * The lowest-ranked facts are cut first.
 */
import { wrapUntrusted } from '@devdigest/reviewer-core';
import type { OnboardingFacts, OnboardingRankedFile } from '../../repo-intel/index.js';
import { buildFirstTasks } from './first-tasks.js';
import { MAX_CRITICAL_PATHS, MAX_READING_PATH } from './limits.js';
import { commandRef, taskRef } from './merge.js';
import { buildRunCommands } from './run-commands.js';

const MAX_ENTRY_CHARS = 400;
const README_CHUNK_CHARS = 400;
/** Files listed as context beyond the ones that get a note. */
const MAX_CONTEXT_FILES = 50;
const MAX_CONTEXT_ROUTES = 60;
const MAX_CONTEXT_SCRIPTS = 40;
const MAX_CONTEXT_FOLDERS = 40;

interface Block {
  heading: string;
  label: string;
  entries: string[];
  /** Blocks are trimmed in ascending order, each from its end. */
  cutOrder: number;
}

const entry = (text: string): string => text.replace(/\s+/g, ' ').slice(0, MAX_ENTRY_CHARS);

function fileLine(file: OnboardingRankedFile): string {
  const facts = [
    ...(file.entryPoint ? ['entry point'] : []),
    `importers: ${file.importers}`,
    ...(file.routes.length ? [`routes: ${file.routes.join(', ')}`] : []),
  ];
  const signatures = file.signatures.length ? ` | ${file.signatures.join(' ; ')}` : '';
  return entry(`${file.path} (${facts.join('; ')})${signatures}`);
}

function chunks(text: string): string[] {
  return text.split('\n').flatMap((line) => {
    const out: string[] = [];
    for (let i = 0; i < line.length; i += README_CHUNK_CHARS) {
      out.push(line.slice(i, i + README_CHUNK_CHARS));
    }
    return out;
  });
}

function blocksOf(facts: OnboardingFacts): Block[] {
  const { stack } = facts;
  const reading = facts.rankedFiles.slice(0, MAX_READING_PATH);
  const context = facts.rankedFiles.slice(MAX_READING_PATH, MAX_READING_PATH + MAX_CONTEXT_FILES);
  const block = (heading: string, label: string, cutOrder: number, entries: string[]): Block => ({
    heading,
    label,
    cutOrder,
    entries,
  });

  return [
    block('Stack', 'stack', 8, [
      entry(`Languages: ${stack.languages.join(', ')}`),
      entry(`Frameworks: ${stack.frameworks.join(', ')}`),
      entry(`Package managers: ${stack.packageManagers.join(', ')}`),
    ]),
    block(
      'Folders (source files)',
      'structure',
      4,
      facts.structure
        .slice(0, MAX_CONTEXT_FOLDERS)
        .map((s) => entry(`${s.path}: ${s.sourceFiles}`)),
    ),
    block(
      'Critical paths (ref = file path)',
      'critical-paths',
      9,
      facts.criticalPaths
        .slice(0, MAX_CRITICAL_PATHS)
        .map((c) => entry(`${c.path} (${c.reason})`)),
    ),
    block(
      'Reading path, in order (ref = file path)',
      'reading-path',
      9,
      reading.map(fileLine),
    ),
    block(
      'Run commands, in order (ref = C number)',
      'commands',
      9,
      buildRunCommands(facts.packages).commands.map((c, i) =>
        entry(`${commandRef(i)}: ${c.command}${c.comment ? ` # ${c.comment}` : ''}`),
      ),
    ),
    block(
      'First tasks, in order (ref = T number)',
      'first-tasks',
      9,
      buildFirstTasks(facts).tasks.map((t, i) => entry(`${taskRef(i)}: ${t.path} — ${t.text}`)),
    ),
    block('Other indexed files, by rank', 'files', 1, context.map(fileLine)),
    block(
      'HTTP routes',
      'routes',
      2,
      facts.routes.slice(0, MAX_CONTEXT_ROUTES).map((r) => entry(`${r.route} (${r.file})`)),
    ),
    block(
      'Scripts',
      'scripts',
      3,
      facts.scripts
        .slice(0, MAX_CONTEXT_SCRIPTS)
        .map((s) =>
          entry(`${s.folder || '.'} ${s.source} ${s.name}${s.command ? `: ${s.command}` : ''}`),
        ),
    ),
    block('README excerpt', 'readme', 5, chunks(facts.readme ?? '')),
  ];
}

function render(blocks: Block[]): string {
  return blocks
    .filter((b) => b.entries.length > 0)
    .map((b) => `## ${b.heading}\n${wrapUntrusted(b.label, b.entries.join('\n'))}`)
    .join('\n\n');
}

/** The user message, at most `budget` tokens by `count`. */
export function buildTourPrompt(
  facts: OnboardingFacts,
  budget: number,
  count: (text: string) => number,
): string {
  const blocks = blocksOf(facts);
  const byCutOrder = [...blocks].sort((a, b) => a.cutOrder - b.cutOrder);
  let message = render(blocks);
  let size = count(message);

  while (size > budget) {
    // Drop enough entries to cover the excess, then count the real message again.
    let excess = size - budget;
    let dropped = 0;
    while (excess > 0) {
      const target = byCutOrder.find((b) => b.entries.length > 0);
      if (!target) break;
      excess -= count(target.entries.pop()!) + 1;
      dropped += 1;
    }
    if (dropped === 0) break;
    message = render(blocks);
    size = count(message);
  }
  return message;
}
