import type { IconName } from "@devdigest/ui";

export interface SkillTabDef {
  key: "config" | "context" | "preview" | "versions" | "stats";
  icon: IconName;
}

/** Skill detail tabs. Evals arrive with M6. */
export const SKILL_TABS: readonly SkillTabDef[] = [
  { key: "config", icon: "Settings" },
  { key: "context", icon: "FileText" },
  { key: "preview", icon: "Eye" },
  { key: "versions", icon: "History" },
  { key: "stats", icon: "BarChart" },
];

export const SKILL_TAB_KEYS: readonly string[] = SKILL_TABS.map((tb) => tb.key);
