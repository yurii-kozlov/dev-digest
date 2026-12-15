import { describe, it, expect } from 'vitest';
import {
  blastSummary,
  buildBlastRadius,
  emptyBlast,
  resolveDegradation,
  type BlastSource,
} from '../src/modules/blast/domain/blast.js';

type Caller = BlastSource['callers'][number];
const caller = (over: Partial<Caller> & Pick<Caller, 'viaSymbol' | 'file'>): Caller => ({
  symbol: 'fn',
  line: 1,
  rank: 0.5,
  ...over,
});
const FULL = { status: 'full' };

describe('buildBlastRadius', () => {
  it('groups callers by the changed symbol they reach and attributes facts only from that group caller files, deduped', () => {
    const source: BlastSource = {
      changedSymbols: [
        { file: 'src/a.ts', name: 'alpha', kind: 'function' },
        { file: 'src/b.ts', name: 'beta', kind: 'function' },
      ],
      callers: [
        caller({ viaSymbol: 'alpha', file: 'src/api.ts', symbol: 'handler', line: 4 }),
        caller({ viaSymbol: 'alpha', file: 'src/api2.ts', symbol: 'other', line: 9 }),
        caller({ viaSymbol: 'beta', file: 'src/job.ts', symbol: 'run', line: 2 }),
      ],
      factsByFile: {
        'src/api.ts': { endpoints: ['GET /x'], crons: [] },
        'src/api2.ts': { endpoints: ['GET /x', 'POST /y'], crons: [] },
        'src/job.ts': { endpoints: [], crons: ['nightly'] },
      },
    };
    const out = buildBlastRadius(source, FULL);
    const by = Object.fromEntries(out.downstream.map((d) => [d.symbol, d]));
    expect(by.alpha!.endpoints_affected).toEqual(['GET /x', 'POST /y']);
    expect(by.alpha!.crons_affected).toEqual([]);
    expect(by.beta!.endpoints_affected).toEqual([]);
    expect(by.beta!.crons_affected).toEqual(['nightly']);
    expect(by.alpha!.callers.map((c) => c.name).sort()).toEqual(['handler', 'other']);
    expect(by.alpha!.callers.find((c) => c.name === 'handler')).toEqual({
      name: 'handler',
      file: 'src/api.ts',
      line: 4,
      endpoints: ['GET /x'],
    });
  });

  it('attaches each caller its own file facts, omitting empty lists', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
        callers: [
          caller({ viaSymbol: 'alpha', file: 'src/api.ts', symbol: 'handler', line: 4 }),
          caller({ viaSymbol: 'alpha', file: 'src/job.ts', symbol: 'run', line: 2 }),
          caller({ viaSymbol: 'alpha', file: 'src/util.ts', symbol: 'helper', line: 7 }),
        ],
        factsByFile: {
          'src/api.ts': { endpoints: ['GET /x'], crons: [] },
          'src/job.ts': { endpoints: [], crons: ['nightly'] },
        },
      },
      FULL,
    );
    const byName = Object.fromEntries(out.downstream[0]!.callers.map((c) => [c.name, c]));
    expect(byName.handler).toEqual({ name: 'handler', file: 'src/api.ts', line: 4, endpoints: ['GET /x'] });
    expect(byName.run).toEqual({ name: 'run', file: 'src/job.ts', line: 2, crons: ['nightly'] });
    expect(byName.helper).toEqual({ name: 'helper', file: 'src/util.ts', line: 7 });
  });

  it('omits per-caller facts when the index has no factsByFile (fallback path)', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
        callers: [caller({ viaSymbol: 'alpha', file: 'src/api.ts', symbol: 'handler', line: 4 })],
      },
      FULL,
    );
    expect(out.downstream[0]!.callers[0]).toEqual({ name: 'handler', file: 'src/api.ts', line: 4 });
  });

  it('drops callers located in the declaring file of the changed symbol', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
        callers: [
          caller({ viaSymbol: 'alpha', file: 'src/a.ts', symbol: 'self' }),
          caller({ viaSymbol: 'alpha', file: 'src/x.ts', symbol: 'ext' }),
        ],
      },
      FULL,
    );
    expect(out.downstream[0]!.callers.map((c) => c.name)).toEqual(['ext']);
  });

  it('keeps a zero-caller symbol in changed_symbols (last) but not in downstream', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: [
          { file: 'src/a.ts', name: 'lonely', kind: 'function' },
          { file: 'src/b.ts', name: 'used', kind: 'function' },
        ],
        callers: [caller({ viaSymbol: 'used', file: 'src/x.ts' })],
      },
      FULL,
    );
    expect(out.changed_symbols.map((s) => s.name)).toEqual(['used', 'lonely']);
    expect(out.downstream.map((d) => d.symbol)).toEqual(['used']);
  });

  it('orders downstream by max caller rank desc, then caller count desc, then name asc; callers by rank desc, file, line', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: ['zeta', 'beta', 'alpha', 'top'].map((name) => ({ file: `src/${name}.ts`, name, kind: 'function' })),
        callers: [
          caller({ viaSymbol: 'zeta', file: 'c.ts', rank: 0.5 }),
          caller({ viaSymbol: 'zeta', file: 'd.ts', rank: 0.1 }),
          caller({ viaSymbol: 'beta', file: 'c.ts', rank: 0.5 }),
          caller({ viaSymbol: 'alpha', file: 'c.ts', rank: 0.5 }),
          caller({ viaSymbol: 'top', file: 'e.ts', rank: 0.9 }),
          caller({ viaSymbol: 'beta', file: 'b.ts', rank: 0.5, line: 20, symbol: 'b20' }),
          caller({ viaSymbol: 'beta', file: 'b.ts', rank: 0.5, line: 3, symbol: 'b3' }),
          caller({ viaSymbol: 'beta', file: 'z.ts', rank: 0.8, symbol: 'bz' }),
        ],
      },
      FULL,
    );
    // top: 0.9 | beta: max 0.8 | zeta & alpha: max 0.5 -> zeta has 2 callers so it precedes alpha despite the name
    expect(out.downstream.map((d) => d.symbol)).toEqual(['top', 'beta', 'zeta', 'alpha']);
    expect(out.downstream[1]!.callers.map((c) => c.name)).toEqual(['bz', 'b3', 'b20', 'fn']);
  });

  it('breaks full ties by symbol name ascending', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: ['b', 'a'].map((name) => ({ file: `${name}.ts`, name, kind: 'function' })),
        callers: [caller({ viaSymbol: 'b', file: 'x.ts' }), caller({ viaSymbol: 'a', file: 'x.ts' })],
      },
      FULL,
    );
    expect(out.downstream.map((d) => d.symbol)).toEqual(['a', 'b']);
  });

  it('returns empty endpoint and cron lists when factsByFile is absent', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: [{ file: 'a.ts', name: 'alpha', kind: 'function' }],
        callers: [caller({ viaSymbol: 'alpha', file: 'x.ts' })],
      },
      FULL,
    );
    expect(out.downstream[0]).toMatchObject({ endpoints_affected: [], crons_affected: [] });
  });

  it('passes a degraded result through with the blast reason', () => {
    const out = buildBlastRadius(
      { changedSymbols: [], callers: [], degraded: true, reason: 'repo_too_large' },
      { status: 'degraded' },
    );
    expect(out).toMatchObject({ degraded: true, reason: 'repo_too_large' });
  });

  it('reports a partial index as degraded index_partial even when repo-intel says it is not degraded', () => {
    const out = buildBlastRadius({ changedSymbols: [], callers: [], degraded: false }, { status: 'partial' });
    expect(out).toMatchObject({ degraded: true, reason: 'index_partial' });
  });

  it('omits reason when not degraded', () => {
    const out = buildBlastRadius({ changedSymbols: [], callers: [] }, FULL);
    expect(out.degraded).toBe(false);
    expect('reason' in out).toBe(false);
  });

  it('handles empty callers with a zero summary', () => {
    const out = buildBlastRadius({ changedSymbols: [], callers: [] }, FULL);
    expect(out).toEqual(emptyBlast());
    expect(out.summary).toBe('0 changed symbols · 0 callers · 0 endpoints · 0 crons');
  });

  it('builds the summary from counts with unique endpoints and crons across symbols', () => {
    const out = buildBlastRadius(
      {
        changedSymbols: ['a', 'b', 'c'].map((name) => ({ file: `${name}.ts`, name, kind: 'function' })),
        callers: [
          caller({ viaSymbol: 'a', file: 'x.ts' }),
          caller({ viaSymbol: 'b', file: 'x.ts' }),
          caller({ viaSymbol: 'b', file: 'y.ts' }),
        ],
        factsByFile: {
          'x.ts': { endpoints: ['GET /x'], crons: ['job'] },
          'y.ts': { endpoints: ['GET /x', 'GET /y'], crons: [] },
        },
      },
      FULL,
    );
    expect(out.summary).toBe('3 changed symbols · 3 callers · 2 endpoints · 1 cron');
  });
});

describe('resolveDegradation', () => {
  it('partial state wins over everything', () => {
    expect(resolveDegradation({ changedSymbols: [], callers: [], degraded: true, reason: 'no_data' }, { status: 'partial', degradedReason: 'flag_off' })).toEqual({
      degraded: true,
      reason: 'index_partial',
    });
  });

  it('state.degradedReason takes precedence over the blast reason', () => {
    expect(
      resolveDegradation({ changedSymbols: [], callers: [], degraded: true, reason: 'no_data' }, { status: 'failed', degradedReason: 'index_failed' }),
    ).toEqual({ degraded: true, reason: 'index_failed' });
  });

  it('falls back to the blast reason, then to no_data', () => {
    const src = { changedSymbols: [], callers: [], degraded: true };
    expect(resolveDegradation({ ...src, reason: 'flag_off' }, { status: 'degraded' })).toEqual({ degraded: true, reason: 'flag_off' });
    expect(resolveDegradation(src, { status: 'degraded' })).toEqual({ degraded: true, reason: 'no_data' });
  });

  it('is not degraded when neither side says so', () => {
    expect(resolveDegradation({ changedSymbols: [], callers: [] }, FULL)).toEqual({ degraded: false });
  });
});

describe('blastSummary', () => {
  it('uses singulars for 1 and plurals otherwise', () => {
    expect(blastSummary({ symbols: 1, callers: 1, endpoints: 1, crons: 1 })).toBe(
      '1 changed symbol · 1 caller · 1 endpoint · 1 cron',
    );
    expect(blastSummary({ symbols: 3, callers: 7, endpoints: 2, crons: 0 })).toBe(
      '3 changed symbols · 7 callers · 2 endpoints · 0 crons',
    );
  });
});
