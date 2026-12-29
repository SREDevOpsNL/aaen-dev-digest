"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, SectionLabel } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import type { OpenProblem } from "@/lib/hooks";
import type { DiffTarget } from "@/lib/diff-target";
import { OpenNotice } from "./OpenNotice";
import { RISK_META } from "./constants";
import { s } from "./styles";

/** Main risks with their files. All model text is shown as plain text. */
export function RiskAreas({
  risks,
  onOpenTarget,
  problem,
}: {
  risks: readonly Risk[];
  onOpenTarget: (target: DiffTarget) => void;
  problem: OpenProblem | null;
}) {
  const t = useTranslations("brief");
  return (
    <section aria-label={t("risks.title")}>
      <SectionLabel icon="Shield">{t("risks.title")}</SectionLabel>
      <div style={s.card}>
        {problem && problem.target.line === null && <OpenNotice problem={problem} />}
        {risks.length === 0 ? (
          <div>{t("noRisks")}</div>
        ) : (
          <ul style={s.items}>
            {risks.map((risk, i) => (
              <RiskItem key={`${i}:${risk.title}`} risk={risk} onOpenTarget={onOpenTarget} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function RiskItem({ risk, onOpenTarget }: { risk: Risk; onOpenTarget: (target: DiffTarget) => void }) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  const meta = RISK_META[risk.severity];

  return (
    <li style={s.item}>
      <div style={s.row}>
        <Badge color={meta.c} bg={meta.bg} icon={meta.icon}>
          {t(`risks.severity.${risk.severity}`)}
        </Badge>
        <button type="button" style={s.expander} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? "▾" : "▸"} {risk.title}
        </button>
      </div>
      {open && <p style={s.text}>{risk.explanation}</p>}
      <div style={s.row}>
        {risk.file_refs.map((file) => (
          <button
            key={file}
            type="button"
            className="mono"
            style={s.link}
            aria-label={t("risks.open", { path: file })}
            onClick={() => onOpenTarget({ file, line: null, commit: null })}
          >
            {file}
          </button>
        ))}
      </div>
    </li>
  );
}
