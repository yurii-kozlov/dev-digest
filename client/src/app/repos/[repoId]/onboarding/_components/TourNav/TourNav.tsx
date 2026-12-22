/* "On this page". */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { OnboardingSectionKind } from "@devdigest/shared";
import { SECTION_KINDS } from "../../_lib/constants";
import { s } from "./styles";

export function TourNav({
  current,
  onSelect,
}: {
  current: OnboardingSectionKind;
  onSelect: (kind: OnboardingSectionKind) => void;
}) {
  const t = useTranslations("onboarding");
  return (
    <nav aria-label={t("onThisPage")} style={s.nav}>
      <div aria-hidden="true" style={s.heading}>
        {t("onThisPage")}
      </div>
      <ul style={s.list}>
        {SECTION_KINDS.map((kind) => (
          <li key={kind}>
            <button
              type="button"
              aria-current={kind === current ? "location" : undefined}
              onClick={() => onSelect(kind)}
              style={{ ...s.entry, ...(kind === current ? s.current : null) }}
            >
              {t(`sections.${kind}`)}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
