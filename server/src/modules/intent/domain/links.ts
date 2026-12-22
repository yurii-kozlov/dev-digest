/**
 * Pure link extraction for the intent layer. The PR description is author
 * controlled, so nothing here fetches anything: it only turns text into TYPED
 * refs. Only GitHub refs are ever resolved (by the application layer, through
 * the authenticated GitHub port); everything else is recorded as `unsupported`.
 */

export const MAX_LINKS = 5;

export interface RepoName {
  owner: string;
  name: string;
}

export type LinkRef =
  | { type: 'issue'; kind: 'linked_issue' | 'linked_pr'; repo?: RepoName; number: number }
  | { type: 'file'; repo: RepoName; ref: string; path: string; sourceKind: 'spec' | 'plan' }
  | { type: 'unsupported'; url: string; reason: string };

/**
 * A match may only begin where a run of scheme characters begins; `\b[a-z]` alone
 * rescans the rest of the run from every word boundary, which is quadratic.
 * Group 1 is the part of the run before the scheme (`1.` in `1.https://…`).
 */
const URL_RE =
  /(?<![a-z0-9+.-])((?:(?!\b[a-z])[a-z0-9+.-])*)\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()[\]"'`]+/gi;
const TRAILING_PUNCTUATION = new Set('.,;:!?*_');
const SHORT_REPO_REF_RE = /(?<![\w/.-])([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d{1,9})\b/g;
const SHORT_REF_RE = /(?<![\w/&.-])#(\d{1,9})\b/g;
const NAME_RE = /^[A-Za-z0-9_.-]+$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const GITHUB_HOSTS = new Set(['github.com', 'www.github.com']);
const RAW_HOST = 'raw.githubusercontent.com';

const unsupported = (url: string, reason: string): LinkRef => ({ type: 'unsupported', url, reason });

/**
 * The form of an unsupported link we keep: scheme + host + path only. Userinfo,
 * query and fragment are dropped because they are where tokens and signed-URL
 * secrets live, and this ref is logged, persisted and shown in the UI.
 */
export function redactUrl(u: URL): string {
  return `${u.protocol}//${u.host}${u.pathname}`;
}

/** A loop, not `/[…]+$/`: that regex is quadratic on a long inner punctuation run. */
function trimTrailingPunctuation(url: string): string {
  let end = url.length;
  while (end > 0 && TRAILING_PUNCTUATION.has(url[end - 1]!)) end -= 1;
  return url.slice(0, end);
}

function fileKind(path: string): 'spec' | 'plan' {
  return /plan/i.test(path) ? 'plan' : 'spec';
}

function safeSegments(pathname: string): string[] | null {
  try {
    const segs = pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
    return segs.some((s) => s === '..' || s === '.' || s.includes('\0')) ? null : segs;
  } catch {
    return null;
  }
}

function classifyUrl(raw: string): LinkRef {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    // Unparseable: we cannot tell which part is safe, so keep none of it.
    return unsupported('(invalid url)', 'invalid url');
  }
  const shown = redactUrl(u);
  if (u.protocol !== 'https:') return unsupported(shown, 'only https links are supported');
  if (u.username || u.password) return unsupported(shown, 'links with credentials are not supported');
  if (u.port) return unsupported(shown, 'links with an explicit port are not supported');
  const host = u.hostname;
  if (IPV4_RE.test(host) || host.startsWith('[')) {
    return unsupported(shown, 'ip address links are not supported');
  }
  const segs = safeSegments(u.pathname);
  if (!segs) return unsupported(shown, 'invalid path');

  if (GITHUB_HOSTS.has(host)) {
    const [owner, name, section, third, ...rest] = segs;
    if (!owner || !name || !NAME_RE.test(owner) || !NAME_RE.test(name)) {
      return unsupported(shown, 'unsupported github url');
    }
    const repo = { owner, name };
    if ((section === 'issues' || section === 'pull') && third && /^\d{1,9}$/.test(third)) {
      return {
        type: 'issue',
        kind: section === 'pull' ? 'linked_pr' : 'linked_issue',
        repo,
        number: Number(third),
      };
    }
    if (section === 'blob' && third && rest.length > 0) {
      const path = rest.join('/');
      return { type: 'file', repo, ref: third, path, sourceKind: fileKind(path) };
    }
    return unsupported(shown, 'unsupported github url');
  }

  if (host === RAW_HOST) {
    const [owner, name, ref, ...rest] = segs;
    if (!owner || !name || !ref || rest.length === 0 || !NAME_RE.test(owner) || !NAME_RE.test(name)) {
      return unsupported(shown, 'unsupported raw url');
    }
    const path = rest.join('/');
    return { type: 'file', repo: { owner, name }, ref, path, sourceKind: fileKind(path) };
  }

  return unsupported(shown, 'host is not supported');
}

function keyOf(ref: LinkRef): string {
  switch (ref.type) {
    case 'issue':
      return `issue:${ref.repo ? `${ref.repo.owner}/${ref.repo.name}`.toLowerCase() : ''}#${ref.number}`;
    case 'file':
      return `file:${ref.repo.owner}/${ref.repo.name}@${ref.ref}:${ref.path}`.toLowerCase();
    case 'unsupported':
      return `unsupported:${ref.url}`;
  }
}

/**
 * Extract linked sources from a PR body, in order of appearance, deduplicated
 * and capped at `limit` (MAX_LINKS by default). `#N`, `owner/repo#N` and closing keywords ("closes #N")
 * all yield an issue ref; URLs are matched by exact host.
 */
export function extractLinkRefs(
  body: string | null | undefined,
  limit: number = MAX_LINKS,
): LinkRef[] {
  if (!body) return [];
  const found: { index: number; ref: LinkRef }[] = [];

  // Blank the URLs out so their path fragments are not re-read as `owner/repo#N` / `#N`.
  const stripped = body.replace(URL_RE, (m, prefix: string, offset: number) => {
    const url = trimTrailingPunctuation(m.slice(prefix.length));
    found.push({ index: offset + prefix.length, ref: classifyUrl(url) });
    return prefix + ' '.repeat(m.length - prefix.length);
  });

  for (const m of stripped.matchAll(SHORT_REPO_REF_RE)) {
    found.push({
      index: m.index ?? 0,
      ref: { type: 'issue', kind: 'linked_issue', repo: { owner: m[1]!, name: m[2]! }, number: Number(m[3]) },
    });
  }
  for (const m of stripped.matchAll(SHORT_REF_RE)) {
    found.push({ index: m.index ?? 0, ref: { type: 'issue', kind: 'linked_issue', number: Number(m[1]) } });
  }

  const seen = new Set<string>();
  const out: LinkRef[] = [];
  for (const { ref } of found.sort((a, b) => a.index - b.index)) {
    const key = keyOf(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
    if (out.length >= limit) break;
  }
  return out;
}
