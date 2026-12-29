/** Pure formatting for the Stats tab. */
export { compactTokens, formatDurationSeconds, formatTimestamp, toPercent, traceHref } from "@/lib/format-stats";

/** Signed USD delta like "-$0.01"; null when unknown on either side or unchanged. */
export function costDelta(
  current: number | null,
  prev: number | null,
): { text: string; better: boolean } | null {
  if (current == null || prev == null) return null;
  const d = current - prev;
  if (Math.abs(d) < 0.005) return null;
  return { text: `${d < 0 ? "-" : "+"}$${Math.abs(d).toFixed(2)}`, better: d < 0 };
}

/** "2026-11-30" (week start) → "Nov 30" for the bar labels. */
export function weekLabel(weekStart: string): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
