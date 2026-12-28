"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import type { ReviewRecord } from "@devdigest/shared";
import { usePrBrief, type OpenProblem } from "@/lib/hooks";
import type { DiffTarget } from "@/lib/diff-target";
import { IntentCard } from "../IntentCard";
import { BlastRadiusCard } from "../BlastRadiusCard";
import { BriefBanner, ReviewFocus, RiskAreas } from "../PrBrief";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null | undefined;
  headSha: string;
  prBody: string | null | undefined;
  reviews: readonly ReviewRecord[];
  onOpenTarget: (target: DiffTarget) => void;
  openProblem: OpenProblem | null;
}

/** The brief banner; Intent with Risk areas beside Blast Radius; Review focus; description. */
export function OverviewTab({ prId, headSha, prBody, reviews, onOpenTarget, openProblem }: OverviewTabProps) {
  const query = usePrBrief(prId);
  const brief = query.data?.state === "ready" ? query.data.brief : null;

  return (
    <>
      {prId && (
        <>
          <BriefBanner prId={prId} query={query} reviews={reviews} />
          <div style={s.columns}>
            <div style={s.column}>
              <IntentCard prId={prId} />
              {brief && <RiskAreas risks={brief.risks} onOpenTarget={onOpenTarget} problem={openProblem} />}
            </div>
            <div style={s.column}>
              <BlastRadiusCard prId={prId} headSha={headSha} />
            </div>
          </div>
          {brief && (
            <ReviewFocus
              items={brief.review_focus}
              commit={brief.meta.snapshot_sha}
              onOpenTarget={onOpenTarget}
              problem={openProblem}
            />
          )}
        </>
      )}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
