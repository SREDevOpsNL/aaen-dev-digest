"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { BriefFocusItem } from "@devdigest/shared";
import type { OpenProblem } from "@/lib/hooks";
import type { DiffTarget } from "@/lib/diff-target";
import { OpenNotice } from "./OpenNotice";
import { s } from "./styles";

/** Where to read first: each item opens its line in Files changed. */
export function ReviewFocus({
  items,
  commit,
  onOpenTarget,
  problem,
}: {
  items: readonly BriefFocusItem[];
  /** The commit the brief was generated from; it goes into the address. */
  commit: string;
  onOpenTarget: (target: DiffTarget) => void;
  problem: OpenProblem | null;
}) {
  const t = useTranslations("brief");
  return (
    <section aria-label={t("focus.title")}>
      <SectionLabel icon="Target">{t("focus.title")}</SectionLabel>
      <div style={s.card}>
        {problem && problem.target.line !== null && <OpenNotice problem={problem} />}
        {items.length === 0 ? (
          <div>{t("focus.empty")}</div>
        ) : (
          <ol style={s.items}>
            {items.map(({ file, line, reason }) => (
              <li key={`${file}:${line}`} style={s.item}>
                <button
                  type="button"
                  className="mono"
                  style={s.link}
                  aria-label={t("focus.open", { path: file, line: String(line) })}
                  onClick={() => onOpenTarget({ file, line, commit })}
                >
                  {file}:{line}
                </button>
                <p style={s.text}>{reason}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
