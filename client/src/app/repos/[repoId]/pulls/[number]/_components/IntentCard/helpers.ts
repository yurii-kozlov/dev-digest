import type { IntentSource } from "@devdigest/shared";
import { CONFIDENCE_LEVELS, SOURCE_STATUSES } from "./constants";

type Confidence = (typeof CONFIDENCE_LEVELS)[number];
type SourceStatus = (typeof SOURCE_STATUSES)[number];

/** Narrow a server string to a known confidence level (falls back to "low"). */
export function confidenceKey(value: string): Confidence {
  return (CONFIDENCE_LEVELS as readonly string[]).includes(value) ? (value as Confidence) : "low";
}

/** Narrow a server string to a known source status (falls back to "unsupported"). */
export function statusKey(value: string): SourceStatus {
  return (SOURCE_STATUSES as readonly string[]).includes(value) ? (value as SourceStatus) : "unsupported";
}

/** Sources worth listing in the footer: everything except the PR title/description themselves. */
export function listedSources(sources: IntentSource[]): IntentSource[] {
  return sources.filter((x) => x.kind !== "pr_title" && x.kind !== "pr_description");
}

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
