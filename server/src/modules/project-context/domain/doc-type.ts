import type { ProjectDocType } from '@devdigest/shared';

const TYPE_SEGMENTS: readonly string[] = ['specs', 'docs', 'insights'];

/**
 * The type is the directory segment nearest to the file that is named
 * `specs`, `docs` or `insights`. A path matched by a custom glob with none of
 * them is plain `docs`.
 */
export function docTypeOf(path: string): ProjectDocType {
  const dirs = path.split('/').slice(0, -1);
  for (let i = dirs.length - 1; i >= 0; i--) {
    const seg = dirs[i] as string;
    if (TYPE_SEGMENTS.includes(seg)) return seg as ProjectDocType;
  }
  return 'docs';
}
