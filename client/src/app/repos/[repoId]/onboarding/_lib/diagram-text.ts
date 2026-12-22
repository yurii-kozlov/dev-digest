/** Turns the server's Mermaid flowchart (one node or edge per line) into a list of
    connections, used as the diagram's text alternative. */

export interface Connection {
  from: string;
  to: string;
  label: string | null;
}

/** A node id with an optional shape, e.g. `n0`, `n0["server.ts"]`, `n0[("db")]`. */
const NODE = String.raw`([A-Za-z0-9_]+)(?:\s*([\[({>]+.*?[\])}]+))?`;
const EDGE = new RegExp(
  String.raw`^\s*${NODE}\s*(?:-->|---|-\.->|==>)\s*(?:\|([^|]*)\|\s*)?${NODE}\s*;?\s*$`,
);
const NODE_LINE = new RegExp(String.raw`^\s*${NODE}\s*;?\s*$`);

/** Drop the shape brackets and quotes around a label; brackets inside quotes stay. */
function unwrap(shape: string): string {
  const quoted = /"(.*)"/.exec(shape);
  return (quoted ? quoted[1]! : shape.replace(/^[[({>/\\]+|[\])}/\\]+$/g, "")).trim();
}

export function diagramConnections(chart: string): Connection[] {
  const names = new Map<string, string>();
  const edges: Connection[] = [];
  const remember = (id: string, shape: string | undefined) => {
    if (shape) names.set(id, unwrap(shape));
  };

  for (const line of chart.split("\n")) {
    const edge = EDGE.exec(line);
    if (edge) {
      const [, from, fromShape, label, to, toShape] = edge;
      remember(from!, fromShape);
      remember(to!, toShape);
      edges.push({ from: from!, to: to!, label: label ? unwrap(label) : null });
      continue;
    }
    const node = NODE_LINE.exec(line);
    if (node) remember(node[1]!, node[2]);
  }

  return edges.map((e) => ({
    from: names.get(e.from) || e.from,
    to: names.get(e.to) || e.to,
    label: e.label,
  }));
}
