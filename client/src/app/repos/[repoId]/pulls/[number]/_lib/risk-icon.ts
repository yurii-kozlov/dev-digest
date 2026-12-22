/* The icon of a risk area, shared by the Intent card and the brief's risk list. */

type RiskIconName = "Shield" | "Boxes" | "Zap" | "Database" | "Lock" | "Globe" | "AlertTriangle";

/** Purely decorative icon for a free-text risk area; the text itself carries the meaning. */
const RISK_ICONS: { test: RegExp; name: RiskIconName; color: string }[] = [
  { test: /auth|secur|permission|token|secret|credential/i, name: "Shield", color: "var(--crit)" },
  { test: /depend|package|librar|ioredis|npm/i, name: "Boxes", color: "var(--warn)" },
  { test: /latenc|perf|round-trip|throughput|slow|n\+1|load/i, name: "Zap", color: "var(--text-muted)" },
  { test: /migrat|schema|data|database|db\b/i, name: "Database", color: "var(--warn)" },
  { test: /api|endpoint|contract|public/i, name: "Globe", color: "var(--info)" },
  { test: /concurren|race|lock/i, name: "Lock", color: "var(--warn)" },
];

export function riskIcon(text: string): { name: RiskIconName; color: string } {
  const hit = RISK_ICONS.find((r) => r.test.test(text));
  return hit ? { name: hit.name, color: hit.color } : { name: "AlertTriangle", color: "var(--warn)" };
}
