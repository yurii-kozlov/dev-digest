"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { s } from "./styles";

interface BlastGraphModalProps {
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Near-fullscreen dialog for the blast-radius graph. Closes on Escape, the × button
 * or a backdrop click; focuses the close button on open, returns focus on close and
 * locks page scroll while open.
 */
export function BlastGraphModal({ onClose, children }: BlastGraphModalProps) {
  const t = useTranslations("blast");
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  React.useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  const X = Icon.X;
  return createPortal(
    <div style={s.overlay}>
      <div style={s.backdrop} onClick={onClose} data-testid="blast-graph-backdrop" />
      <div role="dialog" aria-modal="true" aria-label={t("graph.dialog")} style={s.panel}>
        <button ref={closeRef} type="button" aria-label={t("graph.close")} title={t("graph.close")} style={s.close} onClick={onClose}>
          <X size={18} aria-hidden />
        </button>
        <div style={s.body}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
