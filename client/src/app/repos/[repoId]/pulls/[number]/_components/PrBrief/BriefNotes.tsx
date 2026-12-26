"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BriefCut, BriefInput, PrBriefMeta } from "@devdigest/shared";
import { CUT_ITEMS, CUT_PARTS, INPUT_REASONS, OMISSION_REASONS, OMISSION_TARGETS } from "./constants";
import { knownCode } from "./helpers";
import { s } from "./styles";

const INPUTS = ["intent", "blast", "issue", "documents"] as const;

/** What the brief was written from, what was cut and what was removed. */
export function BriefNotes({ meta }: { meta: PrBriefMeta }) {
  const t = useTranslations("brief");
  const { inputs, cuts, omitted } = meta;

  const describe = (name: (typeof INPUTS)[number], input: BriefInput) => {
    if (input.status === "none" && name === "issue") return t("inputs.noneLinked");
    if (input.status === "none" && name === "documents") return t("inputs.noDocuments");
    const status = t(`inputs.status.${input.status}`);
    if (!input.reason) return status;
    return `${status}: ${t(`inputs.reason.${knownCode(INPUT_REASONS, input.reason, "unknown")}`)}`;
  };

  const cutText = ({ part, action, item, count }: BriefCut) => {
    const values = {
      part: t(`cuts.part.${knownCode(CUT_PARTS, part, "unknown")}`),
      item: item === null ? "" : t(`cuts.item.${knownCode(CUT_ITEMS, item, "unknown")}`),
      count: count ?? 0,
    };
    if (count !== null) return t(action === "skipped" ? "cuts.skippedCount" : "cuts.omittedCount", values);
    if (action === "shortened") return t(item === null ? "cuts.shortened" : "cuts.shortenedItem", values);
    return t("cuts.leftOut", values);
  };

  return (
    <>
      <div>
        <div style={s.heading}>{t("inputs.title")}</div>
        <ul style={s.list} aria-label={t("inputs.title")}>
          <li>{t("inputs.files", { loaded: inputs.files.loaded, total: inputs.files.total })}</li>
          {INPUTS.map((name) => (
            <li key={name}>
              {t(`inputs.${name}`)}: {describe(name, inputs[name])}
            </li>
          ))}
        </ul>
      </div>
      {inputs.documents.sent.length > 0 && (
        <div>
          <div style={s.heading}>{t("inputs.documentsSent")}</div>
          <ul style={s.list} aria-label={t("inputs.documentsSent")}>
            {inputs.documents.sent.map((path) => (
              <li key={path} className="mono" style={s.text}>
                {path}
              </li>
            ))}
          </ul>
        </div>
      )}
      {cuts.length > 0 && (
        <div>
          <div style={s.heading}>{t("cuts.title")}</div>
          <ul style={s.list} aria-label={t("cuts.title")}>
            {cuts.map((cut, i) => (
              <li key={i}>{cutText(cut)}</li>
            ))}
          </ul>
        </div>
      )}
      {omitted.length > 0 && (
        <div>
          <div style={s.heading}>{t("omitted.title")}</div>
          <ul style={s.list} aria-label={t("omitted.title")}>
            {omitted.map(({ target, reason, count }) => (
              <li key={`${target}:${reason}`}>
                {t(`omitted.target.${knownCode(OMISSION_TARGETS, target, "unknown")}`, { count })}
                {" · "}
                {t(`omitted.reason.${knownCode(OMISSION_REASONS, reason, "unknown")}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
