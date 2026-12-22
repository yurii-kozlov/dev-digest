/* IntentCard — the PR's derived intent (M3), on the Overview tab before any
   review results, so the user can check the system understood the task.
   Quoted summary, in/out of scope, risk areas, trust signals (stale / low
   confidence / missing context) and the sources the classifier saw. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { usePrIntent, useClassifyIntent } from "@/lib/hooks/intent";
import { STATUS_COLOR } from "./constants";
import { riskIcon } from "../../_lib/risk-icon";
import { confidenceKey, listedSources, statusKey } from "./helpers";
import { s } from "./styles";

export function IntentCard({
  prId,
  riskAreas,
  riskPlaceholder,
}: {
  prId: string | null;
  /** The brief's risks. When given, they replace the intent's phrases and show in every state. */
  riskAreas?: React.ReactNode;
  /** Shown while there are no risks and no phrases to show yet. */
  riskPlaceholder?: React.ReactNode;
}) {
  const t = useTranslations("intent");
  const tBrief = useTranslations("brief");
  const query = usePrIntent(prId);
  const classify = useClassifyIntent(prId);
  const [showMissing, setShowMissing] = React.useState(false);
  const intent = query.data?.intent ?? null;

  const runClassify = () => classify.mutate();
  const hasPhrases = !!intent && intent.risk_areas.length > 0;
  const otherRisks = riskAreas ?? (hasPhrases ? null : riskPlaceholder);
  // True when the body is the intent itself, which places the risks above its footer.
  let showsIntent = false;

  let body: React.ReactNode;
  if (query.isLoading) {
    body = (
      <div style={s.skeletonStack} aria-busy="true">
        <Skeleton width="80%" height={20} />
        <Skeleton width="100%" height={72} />
      </div>
    );
  } else if (query.isError) {
    body = (
      <div role="alert" style={s.muted}>
        {t("error")}{" "}
        <Button kind="ghost" size="sm" onClick={() => query.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  } else if (classify.isPending && !intent) {
    body = (
      <div aria-live="polite" style={s.muted}>
        {t("classifying")}
      </div>
    );
  } else if (!intent) {
    body = (
      <EmptyState
        icon="Target"
        title={t("empty")}
        body={t("emptyHint")}
        cta={t("classify")}
        onCta={runClassify}
        ctaLoading={classify.isPending}
      />
    );
  } else {
    showsIntent = true;
    const confidence = confidenceKey(intent.confidence);
    const sources = listedSources(intent.sources);
    const hasTrustSignals = intent.stale || confidence === "low" || intent.missing_context.length > 0;
    body = (
      <>
        <p style={s.summary}>“{intent.summary}”</p>

        {hasTrustSignals && (
          <div style={s.badges}>
            {intent.stale && (
              <Badge icon="AlertTriangle" color="var(--warn)" bg="transparent">
                <span title={t("staleHint")}>{t("stale")}</span>
              </Badge>
            )}
            {confidence === "low" && (
              <Badge icon="AlertTriangle" color="var(--warn)" bg="transparent">
                {t("confidence.low")}
              </Badge>
            )}
            {intent.missing_context.length > 0 && (
              <button
                type="button"
                style={s.missingBtn}
                aria-expanded={showMissing}
                onClick={() => setShowMissing((v) => !v)}
              >
                <Badge icon="Info" color="var(--text-secondary)">
                  {t("missingContext", { count: intent.missing_context.length })}
                </Badge>
              </button>
            )}
          </div>
        )}
        {showMissing && (
          <ul style={s.missingList}>
            {intent.missing_context.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}

        <div style={s.columns}>
          <ScopeColumn
            icon="Check"
            tone="in"
            title={t("inScope")}
            items={intent.in_scope}
            none={t("none")}
          />
          <ScopeColumn
            icon="X"
            tone="out"
            title={t("outOfScope")}
            items={intent.out_of_scope}
            none={t("none")}
          />
        </div>

        {otherRisks}
        {!riskAreas && hasPhrases && (
          <>
            <hr style={s.divider} />
            <SectionLabel icon="AlertTriangle">{tBrief("riskAreas")}</SectionLabel>
            <div style={s.chips}>
              {intent.risk_areas.map((r) => {
                const { name, color } = riskIcon(r);
                const I = Icon[name];
                return (
                  <span key={r} style={s.chip}>
                    <I size={15} style={{ color, flexShrink: 0 }} aria-hidden />
                    {r}
                  </span>
                );
              })}
            </div>
          </>
        )}

        {(sources.length > 0 || intent.model) && (
          <div style={s.footer}>
            {sources.map((src) => {
              const status = statusKey(src.status);
              const [color, bg] = STATUS_COLOR[status] ?? STATUS_COLOR.unsupported!;
              return (
                <span key={`${src.kind}:${src.ref}`} style={s.sourceRef} title={src.note ?? undefined}>
                  {t(`sourceKind.${src.kind}`)} <span className="mono">{src.ref}</span>{" "}
                  <Badge color={color} bg={bg} dot>
                    {t(`sourceStatus.${status}`)}
                  </Badge>
                </span>
              );
            })}
            {intent.model && (
              <span style={s.model} className="mono">
                {intent.provider ? `${intent.provider}/` : ""}
                {intent.model}
              </span>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <section style={s.card} aria-label={t("title")}>
      <SectionLabel
        icon="Target"
        right={
          intent ? (
            <Button kind="ghost" size="sm" icon="RefreshCw" loading={classify.isPending} onClick={runClassify}>
              {classify.isPending ? t("classifying") : t("reclassify")}
            </Button>
          ) : undefined
        }
      >
        {t("title")}
      </SectionLabel>
      <div aria-live="polite">{body}</div>
      {!showsIntent && otherRisks}
    </section>
  );
}

function ScopeColumn({
  icon,
  tone,
  title,
  items,
  none,
}: {
  icon: "Check" | "X";
  tone: "in" | "out";
  title: string;
  items: string[];
  none: string;
}) {
  const I = Icon[icon];
  const color = tone === "in" ? "var(--ok)" : "var(--text-muted)";
  return (
    <div>
      <div style={{ ...s.colTitle, color }}>
        <I size={14} aria-hidden />
        {title}
      </div>
      {items.length > 0 ? (
        <ul style={s.list}>
          {items.map((i) => (
            <li key={i} style={{ ...s.item, color: tone === "in" ? "var(--text-primary)" : "var(--text-muted)" }}>
              <span style={s.dot} aria-hidden>
                ·
              </span>
              {i}
            </li>
          ))}
        </ul>
      ) : (
        <div style={s.muted}>{none}</div>
      )}
    </div>
  );
}
