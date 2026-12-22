import { describe, it, expect } from 'vitest';
import { loadConfig, resolveProjectContextGlobs } from '../src/platform/config.js';
import { ConfigError } from '../src/platform/errors.js';

describe('project context search globs', () => {
  it('NFR-7: the default glob matches specs, docs and insights markdown, including dot-directories', () => {
    const { globs, isDocPath } = loadConfig({ NODE_ENV: 'test' } as NodeJS.ProcessEnv).projectContext;

    expect(globs).toEqual(['**/{specs,docs,insights}/**/*.md']);
    for (const path of ['specs/a.md', 'pkg/docs/deep/b.md', 'insights/c.md', '.devdigest/specs/a.md']) {
      expect(isDocPath(path), path).toBe(true);
    }
  });

  it('NFR-7: .git/ and files outside the glob are never docs', () => {
    const { isDocPath } = resolveProjectContextGlobs(undefined);

    for (const path of ['.git/specs/a.md', 'pkg/.git/docs/a.md', 'src/x.md', 'specs/a.txt']) {
      expect(isDocPath(path), path).toBe(false);
    }
  });

  it('NFR-7: .git/ stays excluded even when a configured glob would match it', () => {
    const { isDocPath } = resolveProjectContextGlobs('**/*.md');

    expect(isDocPath('src/x.md')).toBe(true);
    expect(isDocPath('.git/hooks/x.md')).toBe(false);
  });

  it('NFR-7: configured globs replace the default (comma-separated, braces kept)', () => {
    const { globs, isDocPath } = resolveProjectContextGlobs('rules/**/*.md, {adr,rfc}/*.md');

    expect(globs).toEqual(['rules/**/*.md', '{adr,rfc}/*.md']);
    expect(isDocPath('rfc/1.md')).toBe(true);
    expect(isDocPath('specs/a.md')).toBe(false);
  });

  it('NFR-7: an invalid glob stops config loading with a ConfigError naming it', () => {
    for (const bad of ['a/{b', '/abs/**/*.md', '../up/*.md']) {
      let error: unknown;
      try {
        loadConfig({ NODE_ENV: 'test', PROJECT_CONTEXT_GLOBS: bad } as NodeJS.ProcessEnv);
      } catch (e) {
        error = e;
      }
      expect(error, bad).toBeInstanceOf(ConfigError);
      expect((error as Error).message).toContain(`"${bad}"`);
    }
  });
});
