"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ReviewRecord } from "@devdigest/shared";
import { VerdictBanner } from "../VerdictBanner";
import { latestReview } from "./helpers";
import { s } from "./styles";

/** The newest review's verdict and score. The brief itself produces neither. */
export function LatestReview({ reviews }: { reviews: readonly ReviewRecord[] }) {
  const t = useTranslations("brief");
  const review = latestReview(reviews);
  if (!review?.verdict) return null;
  const blockers = review.findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;

  return (
    <div>
      <div style={s.heading}>
        {t("review.label")}
        {/* The banner leaves a zero out, so it is said here. */}
        {blockers === 0 && ` · ${t("review.noBlockers")}`}
      </div>
      <VerdictBanner
        verdict={review.verdict}
        summary={null}
        score={review.score}
        findingsCount={review.findings.length}
        blockers={blockers}
        agentName={review.agent_name}
      />
    </div>
  );
}
