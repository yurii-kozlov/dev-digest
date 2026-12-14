import { describe, it, expect } from 'vitest';
import { capCallersPerSymbol } from '../src/modules/repo-intel/service.js';
import { MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';
import type { BlastCallerRow } from '../src/modules/repo-intel/types.js';

const rows = (viaSymbol: string, n: number, rankFrom = 100): BlastCallerRow[] =>
  Array.from({ length: n }, (_, i) => ({
    file: `src/${viaSymbol}/f${i}.ts`,
    symbol: `caller${i}`,
    viaSymbol,
    line: i + 1,
    rank: rankFrom - i,
  }));

describe('capCallersPerSymbol', () => {
  it('caps each changed symbol separately, so a busy symbol does not starve the others', () => {
    const busy = rows('getContext', MAX_CALLERS_PER_SYMBOL + 15, 1000);
    const quiet = rows('rowsToSettings', 2, 10);
    const out = capCallersPerSymbol([...busy, ...quiet], MAX_CALLERS_PER_SYMBOL);
    expect(out.filter((c) => c.viaSymbol === 'getContext')).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(out.filter((c) => c.viaSymbol === 'rowsToSettings')).toHaveLength(2);
  });

  it('keeps the first (highest-ranked) callers of each symbol, in input order', () => {
    const input = rows('a', 5);
    expect(capCallersPerSymbol(input, 3)).toEqual(input.slice(0, 3));
  });

  it('returns everything when no symbol exceeds the cap', () => {
    const input = [...rows('a', 3), ...rows('b', 4)];
    expect(capCallersPerSymbol(input, MAX_CALLERS_PER_SYMBOL)).toEqual(input);
  });
});
