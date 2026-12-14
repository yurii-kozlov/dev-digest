/** Human-readable run duration, shared by every place that shows elapsed time.
   850 → "850ms" · 6_200 → "6.2s" · 125_000 → "2m 05s" · 3_725_000 → "1h 02m" */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(1)}s`;
  const s = Math.floor(totalSeconds) % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}h ${pad(m)}m` : `${m}m ${pad(s)}s`;
}

/** "2m 05s" / "6.2s" / "850ms" → milliseconds (inverse of formatDuration). */
export function parseDuration(text: string): number {
  const m = text.match(/(\d+)h|(\d+)m|([\d.]+)s|(\d+)ms/g) || [];
  let total = 0;
  for (const part of m) {
    if (part.endsWith("ms")) total += parseInt(part);
    else if (part.endsWith("h")) total += parseInt(part) * 3600000;
    else if (part.endsWith("m")) total += parseInt(part) * 60000;
    else total += parseFloat(part) * 1000;
  }
  return total;
}

/** Mean duration of a set of runs, formatted. */
export function averageDuration(durations: number[]): string {
  const sum = durations.reduce((a, b) => a + b, 0);
  return formatDuration(sum / durations.length);
}
