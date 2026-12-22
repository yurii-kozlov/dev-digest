import type { IconName } from "@devdigest/ui";
import type { OnboardingSectionKind } from "@devdigest/shared";

/** Page order. A client mirror: `@devdigest/shared` is imported as types only. */
export const SECTION_KINDS = [
  "architecture",
  "critical_paths",
  "run_locally",
  "reading_path",
  "first_tasks",
] as const satisfies readonly OnboardingSectionKind[];

export const SECTION_ICONS: Record<OnboardingSectionKind, IconName> = {
  architecture: "Boxes",
  critical_paths: "Activity",
  run_locally: "Command",
  reading_path: "ListChecks",
  first_tasks: "Target",
};

export function isSectionKind(value: string): value is OnboardingSectionKind {
  return (SECTION_KINDS as readonly string[]).includes(value);
}
