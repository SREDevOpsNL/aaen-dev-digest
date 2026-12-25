/* ProjectContextSection — inside Prompt assembly: the documents a run considered,
   with provenance, and the exact text of each included one. Document text is
   untrusted and is only ever shown as text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { ProjectContextRecord } from "@devdigest/shared";
import { shortSha } from "@/components/project-context/helpers";
import { useSkills } from "@/lib/hooks/skills";
import { PromptModalBody } from "../PromptModalBody";
import { contextRows, type ContextDocRow } from "./helpers";

const s = {
  wrap: { border: "1px solid var(--border)", borderRadius: 6, padding: "10px 12px", marginBottom: 8 },
  title: { fontSize: 13, fontWeight: 600, margin: "0 0 6px" },
  muted: { color: "var(--text-muted)", fontSize: 12.5, lineHeight: 1.5 },
  list: { listStyle: "none", margin: "8px 0 0", padding: 0 },
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "6px 0", borderTop: "1px solid var(--border)", fontSize: 12.5 },
  path: { flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" },
  open: { border: "1px solid var(--border)", background: "var(--bg-surface)", color: "var(--text-secondary)", borderRadius: 5, padding: "3px 8px", fontSize: 12, cursor: "pointer" },
} satisfies Record<string, React.CSSProperties>;

export function ProjectContextSection({
  record,
  specs,
}: {
  record: ProjectContextRecord | null | undefined;
  specs: string | null | undefined;
}) {
  const t = useTranslations("runs");
  return (
    <section style={s.wrap} aria-label={t("trace.context.title")}>
      <h4 style={s.title}>{t("trace.context.title")}</h4>
      {record && record.docs.length > 0 ? (
        <Documents record={record} specs={specs} />
      ) : (
        <p style={s.muted}>{t("trace.context.empty")}</p>
      )}
    </section>
  );
}

function Documents({ record, specs }: { record: ProjectContextRecord; specs: string | null | undefined }) {
  const t = useTranslations("runs");
  const skills = useSkills();
  const [opened, setOpened] = React.useState<ContextDocRow>();
  const rows = contextRows(record, specs);

  const sourceName = (source: string) => {
    if (source === "agent") return t("trace.context.agent");
    const skill = skills.data?.find((sk) => `skill:${sk.id}` === source);
    if (skill) return t("trace.context.skill", { name: skill.name });
    return t(skills.data ? "trace.context.deletedSkill" : "trace.context.unnamedSkill");
  };

  const reason = (row: ContextDocRow) => {
    const key = `trace.context.reason.${row.reason ?? "unavailable"}`;
    if (row.reason === "over_document_budget") {
      return t(key, { tokens: row.tokens ?? 0, budget: record.document_budget_tokens });
    }
    if (row.reason === "over_total_budget") {
      return t(key, { tokens: row.runningTokens, budget: record.budget_tokens });
    }
    return t(key);
  };

  return (
    <>
      <p style={s.muted}>
        {t("trace.context.summary", {
          included: record.included_tokens,
          budget: record.budget_tokens,
          skipped: rows.filter((r) => r.status === "skipped").length,
        })}
      </p>
      <ul style={s.list}>
        {rows.map((row) => (
          <li key={row.path} style={s.row}>
            <span className="mono" style={s.path}>{row.path}</span>
            <span>{sourceName(row.source)}</span>
            {row.tokens !== null && <span style={s.muted}>{t("trace.context.tokens", { count: row.tokens })}</span>}
            <span>{row.status === "included" ? t("trace.context.included") : t("trace.context.skipped", { reason: reason(row) })}</span>
            <span className="mono" style={s.muted}>{row.commit_sha ? shortSha(row.commit_sha) : "—"}</span>
            {row.block !== null && (
              <button type="button" style={s.open} aria-label={t("trace.context.openLabel", { path: row.path })} onClick={() => setOpened(row)}>
                {t("trace.context.open")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {opened?.block != null && (
        <Modal width={1200} title={opened.path} onClose={() => setOpened(undefined)}>
          <PromptModalBody text={opened.block} />
        </Modal>
      )}
    </>
  );
}
