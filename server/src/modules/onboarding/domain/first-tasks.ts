/** First tasks from repo signals (SPEC-06 AC-5): untested files, then TODOs. */
import type { OnboardingFacts } from '../../repo-intel/index.js';
import { compareText, MAX_FIRST_TASKS, MAX_ITEM_TEXT_CHARS, truncate } from './limits.js';

export interface FirstTask {
  path: string;
  text: string;
}

export interface FirstTasks {
  tasks: FirstTask[];
  /** Candidates left out by the limit. */
  omitted: number;
}

export function buildFirstTasks(facts: OnboardingFacts): FirstTasks {
  // Without a usable index nothing is known about test imports.
  const untested: FirstTask[] = facts.index.usable
    ? facts.rankedFiles
        .filter((file) => !file.importedByTest)
        .sort((a, b) => b.rank - a.rank || compareText(a.path, b.path))
        .map((file) => ({ path: file.path, text: 'No test file imports this file.' }))
    : [];
  const todos: FirstTask[] = facts.todos.items.map((todo) => ({
    path: todo.path,
    text: truncate(`Line ${todo.line}: ${todo.text}`, MAX_ITEM_TEXT_CHARS),
  }));

  const tasks = [...untested, ...todos].slice(0, MAX_FIRST_TASKS);
  return { tasks, omitted: untested.length + facts.todos.total - tasks.length };
}
