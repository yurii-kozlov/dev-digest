import type { SmartDiffRole } from '@devdigest/shared';

/** Display order of the groups in the smart-diff response. */
export const ROLE_ORDER: readonly SmartDiffRole[] = ['core', 'tests', 'wiring', 'docs', 'boilerplate'];

export interface RoleRule {
  role: SmartDiffRole;
  /** Takes the normalized path (no leading `./`). */
  matches: (path: string) => boolean;
}

const basename = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
const segments = (p: string): string[] => p.split('/');
/** True when any DIRECTORY segment of the path equals one of `dirs`. */
const inDir = (p: string, dirs: readonly string[]): boolean => segments(p).slice(0, -1).some((s) => dirs.includes(s));

const LOCK_FILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'];

/** Precedence order: the first matching rule wins; anything unmatched is `core`. */
export const ROLE_RULES: readonly RoleRule[] = [
  {
    role: 'boilerplate',
    matches: (p) => {
      const b = basename(p);
      return (
        LOCK_FILES.includes(b) ||
        b.endsWith('.lock') ||
        b.endsWith('.snap') ||
        b.endsWith('.min.js') ||
        /\.generated\./.test(b) ||
        inDir(p, ['dist', 'build', '__snapshots__'])
      );
    },
  },
  {
    role: 'tests',
    matches: (p) => {
      const b = basename(p);
      return (
        /\.(test|spec)\.[cm]?[jt]sx?$/.test(b) ||
        /\.it\.test\.[cm]?[jt]sx?$/.test(b) ||
        inDir(p, ['test', 'tests', '__tests__', 'e2e'])
      );
    },
  },
  {
    role: 'wiring',
    matches: (p) => {
      const b = basename(p);
      return (
        b === 'index.ts' ||
        b === 'index.js' ||
        /\.config\./.test(b) ||
        /^tsconfig.*\.json$/.test(b) ||
        b.startsWith('.eslintrc') ||
        b.startsWith('.env') ||
        /^docker-compose.*\.ya?ml$/.test(b) ||
        inDir(p, ['.github', '.claude'])
      );
    },
  },
  {
    role: 'docs',
    matches: (p) => {
      const b = basename(p).toLowerCase();
      return (
        b.endsWith('.md') ||
        b.startsWith('readme') ||
        b.startsWith('changelog') ||
        b.startsWith('license') ||
        inDir(p, ['docs'])
      );
    },
  },
];
