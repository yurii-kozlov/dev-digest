/* IntentCard — the PR's derived intent (M3), shown before the review results.
   Summary, in/out of scope, risk areas, trust signals (stale / low confidence /
   missing context) and the sources the classifier saw. Data via usePrIntent. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, SectionLabel, Skeleton } from "@devdigest/ui";
import { usePrIntent, useClassifyIntent } from "../../../../../../../lib/hooks/intent";
import { STATUS_COLOR } from "./constants";
import { confidenceKey, listedSources, statusKey } from "./helpers";
import { s } from "./styles";

export function IntentCard({ prId }: { prId: string | null }) {
  const t = useTranslations("intent");
  const query = usePrIntent(prId);
  const classify = useClassifyIntent(prId);
  const [showMissing, setShowMissing] = React.useState(false);
  const intent = query.data?.intent ?? null;

  const runClassify = () => classify.mutate();

  let body: React.ReactNode;
  if (query.isLoading) {
    body = (
      <div style={s.skeletonStack} aria-busy="true">
        <Skeleton width="70%" />
        <Skeleton width="100%" height={40} />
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
    const confidence = confidenceKey(intent.confidence);
    const sources = listedSources(intent.sources);
    body = (
      <>
        <blockquote style={s.summary}>{intent.summary}</blockquote>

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
        {showMissing && (
          <ul style={s.missingList}>
            {intent.missing_context.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}

        <div style={s.columns}>
          <ScopeColumn title={t("inScope")} items={intent.in_scope} none={t("none")} />
          <ScopeColumn title={t("outOfScope")} items={intent.out_of_scope} none={t("none")} />
        </div>

        {intent.risk_areas.length > 0 && (
          <>
            <div style={s.colTitle}>{t("riskAreas")}</div>
            <div style={s.chips}>
              {intent.risk_areas.map((r) => (
                <Badge key={r} color="var(--text-secondary)">
                  {r}
                </Badge>
              ))}
            </div>
          </>
        )}

        {sources.length > 0 && (
          <>
            <div style={s.colTitle}>{t("sources")}</div>
            <div style={s.sources}>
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
            </div>
          </>
        )}

        {intent.model && (
          <div style={s.footer} className="mono">
            {intent.provider ? `${intent.provider}/` : ""}
            {intent.model}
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
    </section>
  );
}

function ScopeColumn({ title, items, none }: { title: string; items: string[]; none: string }) {
  return (
    <div>
      <div style={s.colTitle}>{title}</div>
      {items.length > 0 ? (
        <ul style={s.list}>
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      ) : (
        <div style={s.muted}>{none}</div>
      )}
    </div>
  );
}
