import type { SmartDiffRole } from '@devdigest/shared';
import { ROLE_RULES } from './constants.js';

/** Role of a changed file by path. Pure: no I/O, usable without HTTP (e.g. as a prompt pre-filter). */
export function classifyFile(path: string): SmartDiffRole {
  const p = path.replace(/^(\.\/)+/, '');
  for (const rule of ROLE_RULES) if (rule.matches(p)) return rule.role;
  return 'core';
}
