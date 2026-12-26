/** Figure formatters shared by the Stats tab and Agent Performance. */

/** 6200 → "6.2" (seconds, one decimal); null → "—". */
export function formatDurationSeconds(ms: number | null | undefined): string {
  return ms == null ? "—" : (ms / 1000).toFixed(1);
}

/** 0.784 → 78 (whole percent); null stays null. */
export function toPercent(rate: number | null | undefined): number | null {
  return rate == null ? null : Math.round(rate * 100);
}
