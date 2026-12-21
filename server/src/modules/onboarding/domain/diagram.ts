/**
 * The server writes the Mermaid text from the model's nodes and edges: ids are
 * ours, labels are cleaned, and there is one node or edge per line. Image nodes,
 * styling and click handlers cannot occur.
 */
import { MAX_DIAGRAM_NODES } from './limits.js';

export interface DiagramData {
  nodes: ReadonlyArray<{ id: string; label: string }>;
  edges: ReadonlyArray<{ from: string; to: string; label: string | null }>;
}

const MAX_LABEL_CHARS = 80;

function cleanLabel(label: string): string {
  return label
    .replace(/[^\p{L}\p{N} ._/:()@-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LABEL_CHARS)
    .trim();
}

/** Mermaid flowchart text, or null without nodes or with too many of them. */
export function buildDiagram(data: DiagramData | null): string | null {
  if (!data) return null;
  const ids = new Map<string, string>();
  const lines: string[] = [];
  for (const node of data.nodes) {
    const label = cleanLabel(node.label);
    if (!label || ids.has(node.id)) continue;
    const id = `n${ids.size}`;
    ids.set(node.id, id);
    lines.push(`  ${id}["${label}"]`);
  }
  if (ids.size === 0 || ids.size > MAX_DIAGRAM_NODES) return null;

  const edges = new Set<string>();
  for (const edge of data.edges) {
    const from = ids.get(edge.from);
    const to = ids.get(edge.to);
    if (!from || !to) continue;
    const label = edge.label ? cleanLabel(edge.label) : '';
    edges.add(label ? `  ${from} -->|"${label}"| ${to}` : `  ${from} --> ${to}`);
  }
  return ['flowchart LR', ...lines, ...edges].join('\n');
}
