import type { Skill, SkillType } from "@devdigest/shared";
import { SKILL_BODY_MAX, SKILL_DESCRIPTION_MAX, SKILL_NAME_RE } from "../../../../lib/skills";

export interface SkillFormState {
  name: string;
  description: string;
  type: SkillType;
  body: string;
  enabled: boolean;
}

export const EMPTY_FORM: SkillFormState = {
  name: "",
  description: "",
  type: "rubric",
  body: "",
  enabled: true,
};

export function formFromSkill(skill: Skill | undefined): SkillFormState {
  if (!skill) return EMPTY_FORM;
  return {
    name: skill.name,
    description: skill.description,
    type: skill.type,
    body: skill.body,
    enabled: skill.enabled,
  };
}

export function isDirty(form: SkillFormState, saved: SkillFormState): boolean {
  return (
    form.name !== saved.name ||
    form.description !== saved.description ||
    form.type !== saved.type ||
    form.body !== saved.body ||
    form.enabled !== saved.enabled
  );
}

export type FormProblem = "nameInvalid" | "required";

/** Client-side mirror of CreateSkillInput's rules; the server re-validates. */
export function validateForm(form: SkillFormState): FormProblem | null {
  if (!form.name || !form.description.trim() || !form.body.trim()) return "required";
  if (!SKILL_NAME_RE.test(form.name)) return "nameInvalid";
  if (form.description.length > SKILL_DESCRIPTION_MAX || form.body.length > SKILL_BODY_MAX) return "required";
  return null;
}
