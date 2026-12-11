/** Constants for the DiffTab (Files changed): the role groups of the smart diff. */

/** Client mirror of the server's SmartDiffRole (shared runtime values can't be imported client-side), in display order. */
export const SMART_DIFF_ROLES = ["core", "tests", "wiring", "docs", "boilerplate"] as const;
export type SmartRole = (typeof SMART_DIFF_ROLES)[number];

export interface RoleMeta {
  /** Colour of the group's square marker (palette vars only). */
  color: string;
  /** Keys in the `prReview` namespace. */
  labelKey: string;
  descKey: string;
  defaultOpen: boolean;
}

export const ROLE_META: Record<SmartRole, RoleMeta> = {
  core: { color: "var(--accent)", labelKey: "smartDiff.coreLabel", descKey: "smartDiff.coreDesc", defaultOpen: true },
  tests: { color: "var(--ok)", labelKey: "smartDiff.testsLabel", descKey: "smartDiff.testsDesc", defaultOpen: true },
  wiring: { color: "var(--warn)", labelKey: "smartDiff.wiringLabel", descKey: "smartDiff.wiringDesc", defaultOpen: true },
  docs: { color: "var(--accent-text)", labelKey: "smartDiff.docsLabel", descKey: "smartDiff.docsDesc", defaultOpen: false },
  boilerplate: {
    color: "var(--text-muted)",
    labelKey: "smartDiff.boilerplateLabel",
    descKey: "smartDiff.boilerplateDesc",
    defaultOpen: false,
  },
};

export type DiffOrder = "smart" | "original";
