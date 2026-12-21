/* Announces the start and the outcome of a generation in the page's live region. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { OnboardingState } from "@devdigest/shared";

export function useGenerationAnnouncement(
  data: OnboardingState | undefined,
  unfinished: boolean,
  announce: (message: string) => void,
) {
  const t = useTranslations("onboarding.announce");
  const wasRunning = React.useRef(false);

  React.useEffect(() => {
    if (!data) return;
    if (data.state === "generating") {
      if (!wasRunning.current) announce(t("generating"));
      wasRunning.current = true;
      return;
    }
    if (!wasRunning.current) return;
    wasRunning.current = false;
    if (unfinished) announce(t("unfinished"));
    else announce(data.last_failure ? t("failed") : t("ready"));
  }, [data, unfinished, announce, t]);
}
