"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, SectionLabel } from "@devdigest/ui";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { usePrBlast } from "@/lib/hooks";
import { blastReason, blastUnavailable, cronJobCount, downstreamOf, isPartial } from "./helpers";
import { s } from "./styles";

/** What the changed code reaches, from the repository index. No model call. */
export function BlastRadiusCard({ prId, headSha }: { prId: string; headSha: string }) {
  const t = useTranslations("blast");
  const query = usePrBlast(prId, headSha);

  let body: React.ReactNode;
  if (query.data) body = <Blast blast={query.data} />;
  else if (query.isError) body = <div style={s.warn}>{t("loadError")}</div>;
  else body = <div role="status">{t("loading")}</div>;

  return (
    <section aria-label={t("title")}>
      <SectionLabel icon="Workflow">{t("title")}</SectionLabel>
      <div style={s.card}>{body}</div>
    </section>
  );
}

function Blast({ blast }: { blast: BlastRadiusResponse }) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState(false);

  // No counts at all: zeros would read as "no impact".
  if (blastUnavailable(blast)) {
    return (
      <div style={s.warn}>
        <div>{t("unavailable", { reason: t(`reason.${blastReason(blast.reason)}`) })}</div>
        <div>{t("unavailableNote")}</div>
      </div>
    );
  }

  const stats = [
    ["symbols", blast.totals.symbols],
    ["callers", blast.totals.callers],
    ["endpoints", blast.totals.endpoints],
    ["crons", cronJobCount(blast)],
  ] as const;
  const gaps = [
    isPartial(blast) && t("partial", { reason: t("reason.index_partial") }),
    blast.truncated && t("truncated"),
    blast.files_not_indexed.length > 0 && t("notIndexed", { count: blast.files_not_indexed.length }),
    blast.pr_files_incomplete && t("filesIncomplete"),
  ].filter((gap): gap is string => !!gap);

  return (
    <>
      {gaps.length > 0 && (
        <div style={s.warn}>
          {gaps.map((gap) => (
            <div key={gap}>{gap}</div>
          ))}
        </div>
      )}
      <dl style={s.stats}>
        {stats.map(([name, value]) => (
          <div key={name} style={s.stat}>
            <dt style={s.label}>{t(`stat.${name}`)}</dt>
            <dd className="tnum" style={s.value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {blast.changed_symbols.length === 0 ? (
        <div>{t("noSymbols")}</div>
      ) : (
        <>
          <div>
            <Button kind="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? t("hideSymbols") : t("showSymbols")}
            </Button>
          </div>
          {open && <Symbols blast={blast} />}
        </>
      )}
    </>
  );
}

function Symbols({ blast }: { blast: BlastRadiusResponse }) {
  const t = useTranslations("blast");
  return (
    <ul style={s.list}>
      {blast.changed_symbols.map((symbol) => {
        const impact = downstreamOf(blast, symbol);
        const hidden = impact ? impact.callers_total - impact.callers.length : 0;
        return (
          <li key={`${symbol.file}:${symbol.name}`}>
            <span className="mono">{symbol.name}</span> <span style={s.muted}>{symbol.file}</span>
            {impact && impact.callers.length > 0 ? (
              <ul style={s.list}>
                {impact.callers.map((caller) => (
                  <li key={`${caller.file}:${caller.line}:${caller.name}`} className="mono">
                    {caller.name} — {caller.file}:{caller.line}
                  </li>
                ))}
                {hidden > 0 && <li style={s.muted}>{t("moreCallers", { count: hidden })}</li>}
              </ul>
            ) : (
              <div style={s.muted}>{t("noCallers")}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
