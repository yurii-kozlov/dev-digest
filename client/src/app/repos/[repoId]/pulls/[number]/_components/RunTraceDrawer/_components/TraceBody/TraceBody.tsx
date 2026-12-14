/* TraceBody — the Trace tab content: Configuration, Stats, Findings, Prompt
   assembly, Tool calls, and Raw output sections for one persisted RunTrace. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace, FindingRecord } from "@devdigest/shared";
import { PROMPT_COLORS } from "../../constants";
import { formatSeconds, formatTokens } from "../../helpers";
import { averageDuration } from "@/lib/format-duration";
import { renderInlineMarkdown } from "@/lib/markdown-lite";
import { formatCostUsd } from "@/lib/format-cost";
import { s } from "../../styles";
import { TraceSection } from "../TraceSection";
import { ToolCallRow } from "../ToolCallRow";
import { PromptBlock } from "../PromptBlock";
import { FindingsSection } from "../FindingsSection";
import { Row, Stat } from "../atoms";

export function TraceBody({ trace, findings }: { trace: RunTrace; findings: FindingRecord[] }) {
  const t = useTranslations("runs");
  const stats = trace.stats;
  // Average time per tool call, shown next to the total duration.
  const toolDurations = (trace.tool_calls as any[]).map((c) => c.duration_ms);
  console.log("trace stats", stats, toolDurations);
  // Rank each tool call by duration (1 = slowest) and count findings that cite its file.
  const ranked = trace.tool_calls.map((tc) => ({
    tc,
    rank:
      [...trace.tool_calls]
        .sort((a, b) => (b as any).duration_ms - (a as any).duration_ms)
        .indexOf(tc) + 1,
    citedBy: findings.filter((f) => JSON.stringify(tc).includes(f.file)).length,
  }));
  const traceSizeKb = (JSON.stringify(trace).length / 1024).toFixed(1);
  return (
    <>
      <TraceSection icon="Settings" title={t("trace.configuration")}>
        <div style={s.configList}>
          <Row label={t("trace.config.model")}>
            <span className="mono" style={s.configModel}>
              {trace.config.model}
            </span>
          </Row>
          <Row label={t("trace.config.provider")}>
            <span className="mono" style={s.configProvider}>
              {trace.config.provider ?? "—"}
            </span>
          </Row>
          <Row label={t("trace.config.memoryPulled")}>
            <span>{t("trace.config.items", { count: trace.memory_pulled.length })}</span>
          </Row>
          <Row label={t("trace.config.specsRead")}>
            <div style={s.specsWrap}>
              {trace.specs_read.length === 0 ? (
                <span style={s.specsNone}>{t("trace.config.none")}</span>
              ) : (
                trace.specs_read.map((sp, i) => (
                  <span key={i} className="mono" style={s.spec}>
                    {sp}
                  </span>
                ))
              )}
            </div>
          </Row>
        </div>
      </TraceSection>

      <TraceSection
        icon="Gauge"
        title={t("trace.stats")}
        right={
          <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">
            {stats.grounding}
          </Badge>
        }
      >
        <div style={s.statsRow}>
          <Stat label={t("trace.stat.duration")} val={formatSeconds(stats.duration_ms)} />
          <Stat label="Avg tool call" val={averageDuration(toolDurations)} />
          <Stat label={t("trace.stat.tokens")} val={formatTokens(stats.tokens_in, stats.tokens_out)} />
          <Stat label={t("trace.stat.cost")} val={formatCostUsd(stats.cost_usd)} />
          <Stat label={t("trace.stat.findings")} val={stats.findings} />
        </div>
      </TraceSection>

      <FindingsSection findings={findings} />

      <TraceSection icon="FileText" title={t("trace.promptAssembly")} defaultOpen={false}>
        <PromptBlock label={t("trace.prompt.system")} text={trace.prompt_assembly.system} color={PROMPT_COLORS.system} />
        {trace.prompt_assembly.skills != null && (
          <>
            <PromptBlock
              label={
                trace.prompt_assembly.skills_tokens != null
                  ? `${t("trace.prompt.skills")} · ${t("trace.prompt.skillsTokens", { count: trace.prompt_assembly.skills_tokens })}`
                  : t("trace.prompt.skills")
              }
              text={trace.prompt_assembly.skills}
              color={PROMPT_COLORS.skills}
            />
            {(trace.prompt_assembly.skills_detail ?? []).length > 0 && (
              <ul style={s.skillDetailList}>
                {(trace.prompt_assembly.skills_detail ?? []).map((d) => (
                  <li key={d.id} className="mono" style={s.skillDetailItem}>
                    {t("trace.prompt.skillDetail", { name: d.name, version: d.version, tokens: d.tokens })}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {trace.prompt_assembly.memory != null && (
          <PromptBlock label={t("trace.prompt.memory")} text={trace.prompt_assembly.memory} color={PROMPT_COLORS.memory} />
        )}
        {trace.prompt_assembly.intent != null && (
          <PromptBlock label={t("trace.prompt.intent")} text={trace.prompt_assembly.intent} color={PROMPT_COLORS.intent} />
        )}
        {trace.prompt_assembly.repo_map != null && (
          <PromptBlock label={t("trace.prompt.repoMap")} text={trace.prompt_assembly.repo_map} color={PROMPT_COLORS.repoMap} />
        )}
        {trace.prompt_assembly.specs != null && (
          <PromptBlock label={t("trace.prompt.specs")} text={trace.prompt_assembly.specs} color={PROMPT_COLORS.specs} />
        )}
        {trace.prompt_assembly.callers != null && (
          <PromptBlock label={t("trace.prompt.callers")} text={trace.prompt_assembly.callers} color={PROMPT_COLORS.callers} />
        )}
        <PromptBlock label={t("trace.prompt.user")} text={trace.prompt_assembly.user} color={PROMPT_COLORS.user} />
      </TraceSection>

      <TraceSection
        icon="Wrench"
        title={t("trace.toolCalls")}
        right={<Badge color="var(--text-muted)">{trace.tool_calls.length}</Badge>}
      >
        {trace.tool_calls.length === 0 ? (
          <span style={s.noToolCalls}>{t("trace.noToolCalls")}</span>
        ) : (
          ranked.map(({ tc, rank, citedBy }, i) => (
            <div key={i} title={`#${rank} slowest · cited by ${citedBy} findings`}>
              <ToolCallRow tc={tc} />
            </div>
          ))
        )}
      </TraceSection>

      <TraceSection icon="Code" title={t("trace.rawOutput")} defaultOpen={false}>
        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>trace size: {traceSizeKb} KB</div>
        <button type="button" onClick={() => window.open(`/api/raw?run=${trace.config.agent}&out=${trace.raw_output}`)}>
          Open raw in new tab
        </button>
        <div className="mono" style={s.rawPre} dangerouslySetInnerHTML={{ __html: renderInlineMarkdown(trace.raw_output || "—") }} />
      </TraceSection>
    </>
  );
}
