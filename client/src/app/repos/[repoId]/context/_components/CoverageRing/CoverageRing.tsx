/* CoverageRing — share of a doc's code references still found in the repo.
   The value is always shown as text; the ring is decoration (SPEC-05 NFR-3). */
import { useTranslations } from "next-intl";

const SIZE = 44;
const STROKE = 4;

/** Ring colour by value: green when most references still exist, amber, then red. */
function ringColor(coverage: number): string {
  if (coverage >= 70) return "var(--ok)";
  if (coverage >= 40) return "var(--warn)";
  return "var(--crit)";
}
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function CoverageRing({ coverage }: { coverage: number | null }) {
  const t = useTranslations("context.page.coverage");

  if (coverage === null) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10 }} title={t("tooltip")}>
        <span style={{ fontSize: 18, color: "var(--text-muted)" }} aria-hidden="true">
          {t("none")}
        </span>
        <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
          <div style={{ fontWeight: 600 }}>{t("label")}</div>
          <div>{t("noReferences")}</div>
        </div>
      </div>
    );
  }

  const dash = (CIRCUMFERENCE * coverage) / 100;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }} title={t("tooltip")}>
      <div style={{ position: "relative", width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} aria-hidden="true">
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="var(--border)" strokeWidth={STROKE} />
          <circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke={ringColor(coverage)}
            strokeLinecap="round"
            strokeWidth={STROKE}
            strokeDasharray={`${dash} ${CIRCUMFERENCE - dash}`}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        </svg>
        <span
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            fontSize: 11,
            fontWeight: 700,
            color: "var(--text-primary)",
          }}
          aria-label={t("aria", { percent: coverage })}
        >
          {t("value", { percent: coverage })}
        </span>
      </div>
      <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)" }}>
        {t("label")}
      </div>
    </div>
  );
}
