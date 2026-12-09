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
