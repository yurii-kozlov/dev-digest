import { describe, it, expect } from "vitest";
import type { BlastRadiusResponse, DownstreamImpact } from "@devdigest/shared";
import { blastStats, callerHref, connectedIds, graphLayout, symbolsWithoutCallers } from "./helpers";

const impact = (symbol: string, over: Partial<DownstreamImpact> = {}): DownstreamImpact => ({
  symbol,
  callers: [{ name: "handler", file: "src/a.ts", line: 3 }],
  endpoints_affected: [],
  crons_affected: [],
  ...over,
});

describe("blastStats", () => {
  it("counts symbols, all callers and the union of endpoints / crons across symbols", () => {
    const data: BlastRadiusResponse = {
      changed_symbols: [
        { name: "a", file: "a.ts", kind: "function" },
        { name: "b", file: "b.ts", kind: "function" },
        { name: "c", file: "c.ts", kind: "function" },
      ],
      downstream: [
        impact("a", {
          callers: [
            { name: "x", file: "x.ts", line: 1 },
            { name: "y", file: "y.ts", line: 2 },
          ],
          endpoints_affected: ["GET /x", "GET /y"],
          crons_affected: ["nightly"],
        }),
        impact("b", { endpoints_affected: ["GET /x"], crons_affected: ["nightly", "hourly"] }),
      ],
      summary: "",
      degraded: false,
    };
    expect(blastStats(data)).toEqual({ symbols: 3, callers: 3, endpoints: 2, crons: 2 });
  });
});

describe("callerHref", () => {
  it("builds an encoded GitHub blob link pinned to the head sha with the line anchor", () => {
    expect(callerHref("acme/api", "sha1", { file: "src/my dir/a#b.ts", line: 12 })).toBe(
      "https://github.com/acme/api/blob/sha1/src/my%20dir/a%23b.ts#L12",
    );
  });

  it("returns null without a repo full name or a head sha", () => {
    expect(callerHref(null, "sha1", { file: "a.ts", line: 1 })).toBeNull();
    expect(callerHref("acme/api", "", { file: "a.ts", line: 1 })).toBeNull();
  });
});

describe("symbolsWithoutCallers", () => {
  it("returns the changed symbols that have no downstream entry, so the tree accounts for every counted symbol", () => {
    const out = symbolsWithoutCallers({
      changed_symbols: [
        { name: "getContext", file: "ctx.ts", kind: "function" },
        { name: "RequestContext", file: "ctx.ts", kind: "interface" },
      ],
      downstream: [impact("getContext")],
    });
    expect(out).toEqual([{ name: "RequestContext", file: "ctx.ts", kind: "interface" }]);
  });
});

describe("graphLayout", () => {
  const xOf = (model: ReturnType<typeof graphLayout>, kind: string) => [
    ...new Set(model.nodes.filter((n) => n.kind === kind).map((n) => n.x)),
  ];

  it("lays out symbols, callers, endpoints and crons in four left-to-right columns, deterministically", () => {
    const downstream = [
      impact("a", {
        callers: [{ name: "handler", file: "src/api.ts", line: 3, endpoints: ["GET /x"], crons: ["nightly"] }],
        endpoints_affected: ["GET /x"],
        crons_affected: ["nightly"],
      }),
      impact("b"),
    ];
    const model = graphLayout(downstream);
    expect(graphLayout(downstream)).toEqual(model);
    const [sx, cx, ex, kx] = ["symbol", "caller", "endpoint", "cron"].map((k) => xOf(model, k));
    for (const col of [sx, cx, ex, kx]) expect(col).toHaveLength(1);
    expect(sx![0]).toBeLessThan(cx![0]!);
    expect(cx![0]).toBeLessThan(ex![0]!);
    expect(ex![0]).toBeLessThan(kx![0]!);
    expect(model.columns.map((c) => [c.kind, c.count])).toEqual([
      ["symbol", 2],
      ["caller", 2],
      ["endpoint", 1],
      ["cron", 1],
    ]);
    expect(new Set(model.nodes.map((n) => n.id)).size).toBe(model.nodes.length);
  });

  it("draws one node per unique caller / endpoint and links each caller only to its own file's facts", () => {
    const model = graphLayout([
      impact("a", {
        callers: [
          { name: "checkout", file: "src/cart.routes.ts", line: 17, endpoints: ["GET /cart/total", "POST /cart/checkout"] },
          { name: "getOrderPrice", file: "src/orders.routes.ts", line: 13, endpoints: ["GET /orders/:id/price"] },
        ],
        endpoints_affected: ["GET /cart/total", "POST /cart/checkout", "GET /orders/:id/price"],
      }),
      impact("b", {
        callers: [{ name: "checkout", file: "src/cart.routes.ts", line: 17, endpoints: ["GET /cart/total", "POST /cart/checkout"] }],
        endpoints_affected: ["GET /cart/total", "POST /cart/checkout"],
      }),
    ]);
    expect(model.nodes.filter((n) => n.kind === "caller")).toHaveLength(2);
    expect(model.nodes.filter((n) => n.kind === "endpoint")).toHaveLength(3);
    const pairs = model.edges.map((e) => `${e.from} -> ${e.to}`);
    expect(pairs).toContain("c:src/orders.routes.ts#getOrderPrice -> e:GET /orders/:id/price");
    expect(pairs).not.toContain("c:src/orders.routes.ts#getOrderPrice -> e:GET /cart/total");
    expect(pairs).toContain("s:b -> c:src/cart.routes.ts#checkout");
    // a->2 callers, b->1 caller, checkout->2 endpoints, getOrderPrice->1 endpoint
    expect(model.edges).toHaveLength(6);
    const caller = model.nodes.find((n) => n.id === "c:src/orders.routes.ts#getOrderPrice")!;
    expect(caller).toMatchObject({ sublabel: "orders.routes.ts:13", file: "src/orders.routes.ts", line: 13 });
  });

  it("falls back to the symbol's endpoint union when callers carry no per-caller facts", () => {
    const model = graphLayout([
      impact("a", {
        callers: [
          { name: "x", file: "x.ts", line: 1 },
          { name: "y", file: "y.ts", line: 2 },
        ],
        endpoints_affected: ["GET /e"],
      }),
    ]);
    expect(model.edges.filter((e) => e.to === "e:GET /e")).toHaveLength(2);
  });

  it("titles symbols with their kind and declaring file", () => {
    const model = graphLayout([impact("calc")], [{ name: "calc", file: "lib/pricing.ts", kind: "function" }]);
    expect(model.nodes[0]!.title).toBe("calc (function) — lib/pricing.ts");
  });

  it("gives empty columns no width, so a map without crons is three columns wide", () => {
    const withCron = graphLayout([
      impact("a", { callers: [{ name: "h", file: "h.ts", line: 1, endpoints: ["GET /x"], crons: ["nightly"] }] }),
    ]);
    const noCron = graphLayout([impact("a", { callers: [{ name: "h", file: "h.ts", line: 1, endpoints: ["GET /x"] }] })]);
    expect(noCron.width).toBeLessThan(withCron.width);
    expect(Math.max(...noCron.nodes.map((n) => n.x))).toBe(Math.max(...withCron.nodes.filter((n) => n.kind !== "cron").map((n) => n.x)));
  });

  it("returns an empty model for no downstream symbols", () => {
    expect(graphLayout([])).toMatchObject({ nodes: [], edges: [] });
  });
});

describe("connectedIds", () => {
  const model = graphLayout([
    impact("a", {
      callers: [
        { name: "p", file: "p.ts", line: 1, endpoints: ["GET /p"] },
        { name: "q", file: "q.ts", line: 1, crons: ["nightly"] },
      ],
    }),
    impact("b", { callers: [{ name: "r", file: "r.ts", line: 1, endpoints: ["GET /r"] }] }),
  ]);

  it("from a symbol: its callers and everything they reach, nothing from other symbols", () => {
    expect([...connectedIds(model, "s:a")].sort()).toEqual(
      ["s:a", "c:p.ts#p", "c:q.ts#q", "e:GET /p", "k:nightly"].sort(),
    );
  });

  it("from an endpoint: only the callers and symbols upstream of it", () => {
    expect([...connectedIds(model, "e:GET /p")].sort()).toEqual(["e:GET /p", "c:p.ts#p", "s:a"].sort());
  });
});
