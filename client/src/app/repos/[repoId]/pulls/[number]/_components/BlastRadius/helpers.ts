import type { BlastCaller, BlastRadiusResponse, ChangedSymbol, DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { GRAPH } from "./constants";

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

/** Counts for the stat row; endpoints and crons are unique across symbols. */
export function blastStats(data: BlastRadiusResponse): BlastStats {
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  let callers = 0;
  for (const d of data.downstream) {
    callers += d.callers.length;
    d.endpoints_affected.forEach((e) => endpoints.add(e));
    d.crons_affected.forEach((c) => crons.add(c));
  }
  return { symbols: data.changed_symbols.length, callers, endpoints: endpoints.size, crons: crons.size };
}

/**
 * Changed symbols nothing calls (e.g. a type-only interface). They count in the
 * "N symbols" stat, so the tree lists them too, under one collapsed row.
 */
export function symbolsWithoutCallers(data: Pick<BlastRadiusResponse, "changed_symbols" | "downstream">): ChangedSymbol[] {
  const reached = new Set(data.downstream.map((d) => d.symbol));
  return data.changed_symbols.filter((cs) => !reached.has(cs.name));
}

/** GitHub blob link at the PR head, or null when the repo name or sha is unknown. */
export function callerHref(
  repoFullName: string | null,
  headSha: string,
  caller: Pick<BlastCaller, "file" | "line">,
): string | null {
  if (!repoFullName || !headSha) return null;
  return githubBlobUrl(repoFullName, headSha, caller.file, caller.line);
}

export function truncateLabel(text: string, max: number = GRAPH.maxLabel): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

export const GRAPH_COLUMNS: readonly GraphNodeKind[] = ["symbol", "caller", "endpoint", "cron"];

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  x: number;
  y: number;
  height: number;
  label: string;
  /** Muted second line (caller `file:line`). */
  sublabel?: string;
  /** Full text for the native tooltip. */
  title: string;
  /** Caller location, for the GitHub link. */
  file?: string;
  line?: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  /** SVG cubic-bezier path from the right edge of `from` to the left edge of `to`. */
  d: string;
}

export interface GraphColumn {
  kind: GraphNodeKind;
  x: number;
  count: number;
}

export interface GraphModel {
  width: number;
  height: number;
  columns: GraphColumn[];
  nodes: GraphNode[];
  edges: GraphEdge[];
}

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

/**
 * Four columns, one node per unique item: changed symbol → caller → endpoint → cron.
 * Callers link to the endpoints / crons declared in their own file; when the payload
 * has no per-caller facts (older index), every caller links to its symbol's union.
 */
export function graphLayout(downstream: DownstreamImpact[], changedSymbols: ChangedSymbol[] = []): GraphModel {
  const { nodeW, nodeH, callerH, rowGap, colGap, headerH, pad } = GRAPH;
  const byKind: Record<GraphNodeKind, GraphNode[]> = { symbol: [], caller: [], endpoint: [], cron: [] };
  const index = new Map<string, GraphNode>();
  const edges = new Map<string, Omit<GraphEdge, "d">>();

  const add = (node: Omit<GraphNode, "x" | "y" | "height">): string => {
    if (!index.has(node.id)) {
      const full = { ...node, x: 0, y: 0, height: node.kind === "caller" ? callerH : nodeH };
      index.set(node.id, full);
      byKind[node.kind].push(full);
    }
    return node.id;
  };
  const link = (from: string, to: string) => edges.set(`${from}->${to}`, { id: `${from}->${to}`, from, to });

  const declOf = new Map<string, ChangedSymbol[]>();
  for (const cs of changedSymbols) declOf.set(cs.name, [...(declOf.get(cs.name) ?? []), cs]);

  for (const d of downstream) {
    const decl = declOf.get(d.symbol) ?? [];
    const where = decl.map((x) => `${x.name} (${x.kind}) — ${x.file}`).join("\n");
    const sid = add({ id: `s:${d.symbol}`, kind: "symbol", label: truncateLabel(`${d.symbol}()`), title: where || d.symbol });
    const perCaller = d.callers.some((c) => c.endpoints !== undefined || c.crons !== undefined);
    for (const c of d.callers) {
      const cid = add({
        id: `c:${c.file}#${c.name}`,
        kind: "caller",
        label: truncateLabel(c.name),
        sublabel: truncateLabel(`${fileName(c.file)}:${c.line}`),
        title: `${c.name} — ${c.file}:${c.line}`,
        file: c.file,
        line: c.line,
      });
      link(sid, cid);
      const endpoints = perCaller ? (c.endpoints ?? []) : d.endpoints_affected;
      const crons = perCaller ? (c.crons ?? []) : d.crons_affected;
      for (const e of endpoints) link(cid, add({ id: `e:${e}`, kind: "endpoint", label: truncateLabel(e), title: e }));
      for (const k of crons) link(cid, add({ id: `k:${k}`, kind: "cron", label: truncateLabel(k), title: k }));
    }
  }

  // Empty columns (e.g. no crons) take no space, so the map stays centred.
  let height = 0;
  let col = 0;
  const columns = GRAPH_COLUMNS.map((kind) => {
    const x = pad + col * (nodeW + colGap);
    if (byKind[kind].length > 0) col += 1;
    let y = headerH;
    for (const n of byKind[kind]) {
      n.x = x;
      n.y = y;
      y += n.height + rowGap;
    }
    height = Math.max(height, y);
    return { kind, x, count: byKind[kind].length };
  });

  const nodes = GRAPH_COLUMNS.flatMap((k) => byKind[k]);
  const out: GraphEdge[] = [...edges.values()].map((e) => {
    const a = index.get(e.from)!;
    const b = index.get(e.to)!;
    return { ...e, d: curve(a.x + nodeW, a.y + a.height / 2, b.x, b.y + b.height / 2) };
  });
  const width = col === 0 ? 0 : pad * 2 + col * nodeW + (col - 1) * colGap;
  return { width, height: height + pad, columns, nodes, edges: out };
}

/** Node ids on any path through `id`: everything it reaches plus everything that reaches it. */
export function connectedIds(model: Pick<GraphModel, "edges">, id: string): Set<string> {
  const walk = (start: string, next: (e: GraphEdge) => [string, string]) => {
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of model.edges) {
        const [from, to] = next(e);
        if (from === cur && !seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
    return seen;
  };
  const down = walk(id, (e) => [e.from, e.to]);
  const up = walk(id, (e) => [e.to, e.from]);
  return new Set([...down, ...up]);
}
