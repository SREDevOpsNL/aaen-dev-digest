"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, SectionLabel } from "@devdigest/ui";
import type { PrBriefView, ReviewRecord } from "@devdigest/shared";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { reloadSnapshot, useGenerateBrief, useIntentRunning, useSnapshotReload } from "@/lib/hooks";
import { ApiError } from "@/lib/api";
import { formatUsdCost } from "@/lib/format-cost";
import { BriefNotes } from "./BriefNotes";
import { SkeletonLines } from "./BriefSkeleton";
import { LatestReview } from "./LatestReview";
import { ERROR_CODES, STALE_REASONS } from "./constants";
import { knownCode } from "./helpers";
import { s } from "./styles";

/**
 * The PR Brief banner: the summary, what it cost and was written from, and the
 * only button that generates a brief. Nothing here starts a generation by itself.
 */
export function BriefBanner({
  prId,
  query,
  reviews,
}: {
  prId: string;
  query: UseQueryResult<PrBriefView>;
  reviews: readonly ReviewRecord[];
}) {
  const t = useTranslations("brief");
  const { generate, isGenerating, error } = useGenerateBrief(prId);
  const intentRunning = useIntentRunning(prId);
  const reload = useSnapshotReload(prId);
  const qc = useQueryClient();
  const view = query.data;
  const brief = view?.state === "ready" ? view.brief : null;
  const blocked = isGenerating || intentRunning;
  const label = isGenerating
    ? t("generating")
    : intentRunning
      ? t("waitingIntent")
      : brief
        ? t("regenerate")
        : t("generate");

  return (
    <section aria-label={t("title")}>
      <SectionLabel
        icon="Sparkles"
        right={
          view ? (
            <Button kind={brief ? "secondary" : "primary"} size="sm" onClick={generate} disabled={blocked}>
              {label}
            </Button>
          ) : undefined
        }
      >
        {t("title")}
      </SectionLabel>
      <div style={s.card}>
        <div style={s.muted}>{t("factsOnly")}</div>

        {isGenerating && (
          <div role="status" style={s.notice("info")}>
            {t("generatingStatus")}
          </div>
        )}
        {error && !isGenerating && <Failure error={error} onRetry={generate} disabled={blocked} />}
        {reload === "loading" && (
          <div role="status" style={s.notice("info")}>
            {t("updating")}
          </div>
        )}
        {reload === "failed" && (
          <div role="alert" style={s.notice("error")}>
            {t("updateFailed")}{" "}
            <Button kind="ghost" size="sm" onClick={() => void reloadSnapshot(qc, prId)}>
              {t("retry")}
            </Button>
          </div>
        )}

        {!view && !query.isError && <div role="status">{t("loading")}</div>}
        {query.isError && !view && (
          <div role="alert" style={s.notice("error")}>
            {t("loadError")}{" "}
            <Button kind="ghost" size="sm" onClick={() => void query.refetch()}>
              {t("retry")}
            </Button>
          </div>
        )}
        {view && !brief && !isGenerating && <div>{t("empty")}</div>}

        {isGenerating && !brief && <SkeletonLines widths={["95%", "88%", "55%"]} />}
        {view && brief && <Ready view={view} brief={brief} />}
        <LatestReview reviews={reviews} />
        {brief && <BriefNotes meta={brief.meta} />}
      </div>
    </section>
  );
}

function Ready({ view, brief }: { view: PrBriefView; brief: NonNullable<PrBriefView["brief"]> }) {
  const t = useTranslations("brief");
  const { meta } = brief;
  const seconds = (Date.parse(meta.finished_at) - Date.parse(meta.started_at)) / 1000;

  return (
    <>
      {view.stale && (
        <div style={s.notice("warn")}>
          <Badge color="var(--warn)" bg="transparent" icon="Clock">
            {t("stale.badge")}
          </Badge>
          <div>{t("stale.intro")}</div>
          <ul style={s.list}>
            {view.stale_reasons.map((reason) => (
              <li key={reason}>{t(`stale.reason.${knownCode(STALE_REASONS, reason, "unknown")}`)}</li>
            ))}
          </ul>
        </div>
      )}
      {view.intent_available && <div style={s.notice("info")}>{t("intentAvailable")}</div>}
      {meta.demo && (
        <div>
          <Badge icon="Info">{t("demo")}</Badge>
        </div>
      )}
      <p style={{ ...s.text, ...s.summary }}>{brief.summary}</p>
      <div style={{ ...s.row, ...s.muted }}>
        <span>{t("meta.model", { model: meta.model })}</span>
        <span>{t("meta.generated", { time: new Date(meta.finished_at).toLocaleString() })}</span>
        {Number.isFinite(seconds) && seconds >= 0 && (
          <span>{t("meta.duration", { seconds: seconds.toFixed(1) })}</span>
        )}
        <span>{t("meta.tokens", { input: meta.tokens_in, output: meta.tokens_out })}</span>
        <span>
          {meta.cost_usd === null ? t("meta.costUnknown") : t("meta.cost", { cost: formatUsdCost(meta.cost_usd) })}
        </span>
      </div>
    </>
  );
}

/** Why the last generation failed, in the client's own words, and a way to try again. */
function Failure({ error, onRetry, disabled }: { error: Error; onRetry: () => void; disabled: boolean }) {
  const t = useTranslations("brief");
  const code = knownCode(ERROR_CODES, error instanceof ApiError ? error.code : null, "general");
  const provider = (error instanceof ApiError ? (error.details as { provider?: unknown } | undefined) : undefined)
    ?.provider;

  return (
    <div role="alert" style={s.notice("error")}>
      <div>
        {t(`error.${code}`, { provider: typeof provider === "string" ? provider : t("unknownProvider") })}
      </div>
      <div style={s.row}>
        {code === "no_api_key" && <Link href="/settings/api-keys">{t("openSettings")}</Link>}
        <Button kind="ghost" size="sm" onClick={onRetry} disabled={disabled}>
          {t("tryAgain")}
        </Button>
      </div>
    </div>
  );
}
