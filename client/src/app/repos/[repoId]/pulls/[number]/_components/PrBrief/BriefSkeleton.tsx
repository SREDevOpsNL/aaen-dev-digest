"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Skeleton, type IconName } from "@devdigest/ui";
import { s } from "./styles";

/** Placeholder text lines. Decorative: the banner's status message says what is going on. */
export function SkeletonLines({ widths }: { widths: readonly string[] }) {
  return (
    <div aria-hidden="true" data-testid="brief-skeleton" style={s.skeleton}>
      {widths.map((width, i) => (
        <Skeleton key={i} width={width} />
      ))}
    </div>
  );
}

function SectionSkeleton({ icon, title, widths }: { icon: IconName; title: string; widths: readonly string[] }) {
  return (
    <section aria-label={title} aria-busy="true">
      <SectionLabel icon={icon}>{title}</SectionLabel>
      <div style={s.card}>
        <SkeletonLines widths={widths} />
      </div>
    </section>
  );
}

/** Stand in for the two lists while the first brief of a PR is generated. */
export function RiskAreasSkeleton() {
  const t = useTranslations("brief");
  return <SectionSkeleton icon="Shield" title={t("risks.title")} widths={["70%", "45%", "60%", "40%"]} />;
}

export function ReviewFocusSkeleton() {
  const t = useTranslations("brief");
  return <SectionSkeleton icon="Target" title={t("focus.title")} widths={["40%", "85%", "35%", "75%"]} />;
}
