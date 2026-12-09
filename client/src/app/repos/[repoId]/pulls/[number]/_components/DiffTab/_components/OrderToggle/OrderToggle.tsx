/* OrderToggle — segmented "Smart order | Original order" control. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { DiffOrder } from "../../constants";
import { s } from "./styles";

export function OrderToggle({ value, onChange }: { value: DiffOrder; onChange: (next: DiffOrder) => void }) {
  const t = useTranslations("prReview");
  const options: { id: DiffOrder; label: string }[] = [
    { id: "smart", label: t("smartDiff.smartOrder") },
    { id: "original", label: t("smartDiff.originalOrder") },
  ];
  return (
    <div role="group" style={s.wrap}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          style={s.button(value === o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
