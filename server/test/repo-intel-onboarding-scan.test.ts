/**
 * Which calls count as HTTP routes in the onboarding facts (SPEC-06 AC-1),
 * scanned from a real working copy without an index.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { collectOnboardingFacts } from '../src/modules/repo-intel/pipeline/onboarding-scan.js';
import type { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import { extractEndpoints } from '../src/adapters/codeindex/extract.js';
import { LibManifestParser } from '../src/adapters/manifests/index.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import type { Container } from '../src/platform/container.js';
import { cleanupTempDirs, tempDir, writeFiles } from './helpers/project-context.js';

afterEach(async () => {
  await cleanupTempDirs();
});

async function routesOf(files: Record<string, string>): Promise<string[]> {
  const root = await tempDir();
  await writeFiles(root, files);
  const facts = await collectOnboardingFacts(
    { git: new MockGitClient(), manifests: new LibManifestParser() } as unknown as Container,
    {} as RepoIntelRepository,
    { repoId: 'r', ref: { owner: 'a', name: 'b' }, clonePath: root, useIndex: false },
  );
  return facts.routes.map((r) => `${r.file}: ${r.route}`);
}

describe('routes in onboarding facts', () => {
  it('SPEC-06 AC-1: B-6: client calls of a frontend file are not routes', async () => {
    expect(
      await routesOf({
        'web/login.ts': [
          "import { api } from './client';",
          "api.post('/login', body);",
          "api.get('/me');",
          '',
        ].join('\n'),
      }),
    ).toEqual([]);
  });

  it('SPEC-06 AC-1: B-6: a settings read or a path without a leading slash is not a route', async () => {
    expect(
      await routesOf({
        'src/server.ts': [
          "import express from 'express';",
          "const port = app.get('port');",
          "app.get('/health', handler);",
          "client.request({ method: 'POST', url: 'oauth/token' });",
          '',
        ].join('\n'),
      }),
    ).toEqual(['src/server.ts: GET /health']);
  });

  it('SPEC-06 AC-1: B-6: api.<verb> counts in a file that uses fastify or express', async () => {
    expect(
      await routesOf({
        'src/a.ts': [
          "import type { FastifyInstance } from 'fastify';",
          'export default async function routes(api: FastifyInstance) {',
          "  api.post('/orders', handler);",
          '}',
          '',
        ].join('\n'),
        'src/b.js': [
          "const express = require('express');",
          'const api = express.Router();',
          "api.get('/items', handler);",
          '',
        ].join('\n'),
        'src/c.ts': "api.delete('/session');\n",
      }),
    ).toEqual(['src/a.ts: POST /orders', 'src/b.js: GET /items']);
  });

  it('SPEC-06 NFR-11: B-6: extractEndpoints keeps its result for its other callers', () => {
    expect(extractEndpoints("api.post('/login')\napp.get('port')\n")).toEqual([
      'POST /login',
      'GET port',
    ]);
  });
});
