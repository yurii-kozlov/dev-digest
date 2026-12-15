/**
 * Blast radius: pure mapping from the repo-intel result to the contract.
 * No I/O. Local structural types keep the domain independent of the repo-intel module.
 */
import type {
  BlastCaller,
  BlastDegradedReason,
  BlastRadiusResponse,
  ChangedSymbol,
  DownstreamImpact,
} from '@devdigest/shared';

/** Structural subset of repo-intel's `BlastResult` that the mapper reads. */
export interface BlastSource {
  changedSymbols: Array<{ file: string; name: string; kind: string }>;
  callers: Array<{ file: string; symbol: string; viaSymbol: string; line: number; rank: number }>;
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
  degraded?: boolean;
  reason?: BlastDegradedReason;
}

/** Structural subset of repo-intel's `IndexState`. */
export interface IndexStateLite {
  status: string;
  degradedReason?: BlastDegradedReason;
}

export interface Degradation {
  degraded: boolean;
  reason?: BlastDegradedReason;
}

/** A partial index is reported as degraded even though repo-intel serves it as complete. */
export function resolveDegradation(blast: BlastSource, state: IndexStateLite): Degradation {
  if (state.status === 'partial') return { degraded: true, reason: 'index_partial' };
  if (blast.degraded) return { degraded: true, reason: state.degradedReason ?? blast.reason ?? 'no_data' };
  return { degraded: false };
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Deterministic one-line summary, e.g. "3 changed symbols · 7 callers · 2 endpoints · 1 cron". */
export function blastSummary(counts: { symbols: number; callers: number; endpoints: number; crons: number }): string {
  return [
    plural(counts.symbols, 'changed symbol', 'changed symbols'),
    plural(counts.callers, 'caller', 'callers'),
    plural(counts.endpoints, 'endpoint', 'endpoints'),
    plural(counts.crons, 'cron', 'crons'),
  ].join(' · ');
}

interface Group {
  callers: BlastCaller[];
  maxRank: number;
  endpoints: string[];
  crons: string[];
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Empty (non-degraded) response for a PR without changed files. */
export function emptyBlast(): BlastRadiusResponse {
  return {
    changed_symbols: [],
    downstream: [],
    summary: blastSummary({ symbols: 0, callers: 0, endpoints: 0, crons: 0 }),
    degraded: false,
  };
}

export function buildBlastRadius(source: BlastSource, state: IndexStateLite): BlastRadiusResponse {
  const declFiles = new Map<string, Set<string>>();
  for (const s of source.changedSymbols) {
    const files = declFiles.get(s.name) ?? new Set<string>();
    files.add(s.file);
    declFiles.set(s.name, files);
  }

  // Group callers by the changed symbol they reach; a caller in the symbol's own file is not downstream.
  const ranked = new Map<string, Array<{ caller: BlastCaller; rank: number }>>();
  const seen = new Set<string>();
  for (const c of source.callers) {
    if (declFiles.get(c.viaSymbol)?.has(c.file)) continue;
    const key = `${c.viaSymbol}\u0000${c.file}\u0000${c.line}\u0000${c.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = ranked.get(c.viaSymbol) ?? [];
    // Per-caller facts let consumers draw caller → endpoint edges precisely
    // (the group union below loses which caller reaches which endpoint).
    const facts = source.factsByFile?.[c.file];
    const caller: BlastCaller = { name: c.symbol, file: c.file, line: c.line };
    if (facts?.endpoints.length) caller.endpoints = [...facts.endpoints];
    if (facts?.crons.length) caller.crons = [...facts.crons];
    list.push({ caller, rank: c.rank });
    ranked.set(c.viaSymbol, list);
  }

  const groups = new Map<string, Group>();
  for (const [name, list] of ranked) {
    list.sort(
      (a, b) =>
        b.rank - a.rank || compareText(a.caller.file, b.caller.file) || a.caller.line - b.caller.line,
    );
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const { caller } of list) {
      const facts = source.factsByFile?.[caller.file];
      for (const e of facts?.endpoints ?? []) endpoints.add(e);
      for (const c of facts?.crons ?? []) crons.add(c);
    }
    groups.set(name, {
      callers: list.map((x) => x.caller),
      maxRank: Math.max(...list.map((x) => x.rank)),
      endpoints: [...endpoints],
      crons: [...crons],
    });
  }

  const rankOf = (name: string) => groups.get(name)?.maxRank ?? -1;
  const countOf = (name: string) => groups.get(name)?.callers.length ?? 0;
  const compareNames = (a: string, b: string) =>
    rankOf(b) - rankOf(a) || countOf(b) - countOf(a) || compareText(a, b);

  const changed_symbols: ChangedSymbol[] = [...source.changedSymbols].sort(
    (a, b) => compareNames(a.name, b.name) || compareText(a.file, b.file),
  );

  const downstream: DownstreamImpact[] = [...groups.keys()].sort(compareNames).map((name) => {
    const g = groups.get(name)!;
    return { symbol: name, callers: g.callers, endpoints_affected: g.endpoints, crons_affected: g.crons };
  });

  const endpoints = new Set(downstream.flatMap((d) => d.endpoints_affected));
  const crons = new Set(downstream.flatMap((d) => d.crons_affected));
  const summary = blastSummary({
    symbols: changed_symbols.length,
    callers: downstream.reduce((n, d) => n + d.callers.length, 0),
    endpoints: endpoints.size,
    crons: crons.size,
  });

  const { degraded, reason } = resolveDegradation(source, state);
  return { changed_symbols, downstream, summary, degraded, ...(reason ? { reason } : {}) };
}
