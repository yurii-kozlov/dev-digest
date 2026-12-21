/* Which section is current and which are collapsed; follows `#<kind>` links. */
"use client";

import React from "react";
import type { OnboardingSectionKind } from "@devdigest/shared";
import { isSectionKind, SECTION_KINDS } from "./constants";

export function useSectionNavigation(hasTour: boolean) {
  const [current, setCurrent] = React.useState<OnboardingSectionKind>(SECTION_KINDS[0]);
  const [collapsed, setCollapsed] = React.useState<ReadonlySet<OnboardingSectionKind>>(new Set());

  const select = React.useCallback((kind: OnboardingSectionKind) => {
    setCurrent(kind);
    setCollapsed((prev) => new Set([...prev].filter((k) => k !== kind)));
    document.getElementById(kind)?.scrollIntoView?.({ block: "start" });
  }, []);

  const toggle = (kind: OnboardingSectionKind) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(kind)) next.add(kind);
      return next;
    });

  // The sections exist only once the tour has loaded, so the hash is read then.
  React.useEffect(() => {
    if (!hasTour) return;
    const followHash = () => {
      const kind = window.location.hash.slice(1);
      if (isSectionKind(kind)) select(kind);
    };
    followHash();
    window.addEventListener("hashchange", followHash);
    return () => window.removeEventListener("hashchange", followHash);
  }, [hasTour, select]);

  return { current, collapsed, select, toggle };
}
