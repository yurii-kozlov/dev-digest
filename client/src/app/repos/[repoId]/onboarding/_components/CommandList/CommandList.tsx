/* Run commands, numbered; copying takes the command without its comment. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { IconBtn } from "@devdigest/ui";
import type { OnboardingItem } from "@devdigest/shared";
import { s } from "./styles";

export function CommandList({
  items,
  onCopy,
}: {
  items: OnboardingItem[];
  onCopy: (command: string) => void;
}) {
  const t = useTranslations("onboarding.command");
  return (
    <ol style={s.list}>
      {items.map((item, i) => {
        const { command } = item;
        return (
          <li key={`${i}:${command}`} style={s.row}>
            <span aria-hidden="true" style={s.number}>
              {i + 1}
            </span>
            <span className="mono" style={s.command}>
              {command}
              {item.text && <span style={s.comment}>{command ? ` # ${item.text}` : item.text}</span>}
            </span>
            {command && (
              <IconBtn icon="Copy" label={t("copy", { command })} onClick={() => onCopy(command)} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
