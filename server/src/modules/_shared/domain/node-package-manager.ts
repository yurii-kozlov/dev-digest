/**
 * Which package manager a Node package folder uses (SPEC-06 AC-4). Pure: shared
 * by the stack facts (repo-intel) and the run commands (onboarding).
 */

export interface NodePackageFolder {
  /** Repo-relative folder; '' is the root. */
  folder: string;
  /** File names in the folder. */
  files: readonly string[];
  node: { packageManager?: string | null } | null;
}

const NODE_LOCKFILES: ReadonlyArray<[string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
];

/** The folder's own `packageManager` field or lockfile. */
function declared(pkg: NodePackageFolder): string | null {
  const lockfile = NODE_LOCKFILES.find(([file]) => pkg.files.includes(file));
  return pkg.node?.packageManager ?? lockfile?.[1] ?? null;
}

/** Own declaration, else the nearest ancestor folder's, else npm. */
export function nodePackageManager(
  pkg: NodePackageFolder,
  packages: readonly NodePackageFolder[],
): string {
  const nearestFirst = packages
    .filter((p) => p.folder === '' || pkg.folder.startsWith(`${p.folder}/`))
    .sort((a, b) => b.folder.length - a.folder.length);
  for (const candidate of [pkg, ...nearestFirst]) {
    const found = declared(candidate);
    if (found) return found;
  }
  return 'npm';
}
