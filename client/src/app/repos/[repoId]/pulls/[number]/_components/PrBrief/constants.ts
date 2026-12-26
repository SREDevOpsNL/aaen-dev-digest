import type { IconName } from "@devdigest/ui";
import type { RiskSeverity } from "@devdigest/shared";

/** Severity is always written out; the colour and icon only repeat it. */
export const RISK_META: Record<RiskSeverity, { c: string; bg: string; icon: IconName }> = {
  high: { c: "var(--crit)", bg: "var(--crit-bg)", icon: "AlertOctagon" },
  medium: { c: "var(--warn)", bg: "var(--warn-bg)", icon: "AlertTriangle" },
  low: { c: "var(--info)", bg: "var(--info-bg)", icon: "Info" },
};

/** Codes that have their own text in `brief.json`; any other gets a general one. */
export const ERROR_CODES = [
  "files_not_loaded",
  "snapshot_not_agreeing",
  "freshness_not_confirmed",
  "no_api_key",
  "request_too_large",
  "rate_limited",
  "provider_error",
  "invalid_answer",
  "timeout",
];
export const STALE_REASONS = ["snapshot_changed", "head_changed", "prompt_changed", "context_changed"];
export const INPUT_REASONS = [
  "not_generated",
  "failed",
  "stale",
  "no_api_key",
  "flag_off",
  "no_data",
  "index_failed",
  "index_partial",
  "several_issues",
  "timeout",
  "no_token",
  "unreadable",
  "clone_unavailable",
  "skipped",
  "over_budget",
  "error",
];
export const CUT_PARTS = ["title", "description", "issue", "intent", "blast", "files", "documents"];
export const CUT_ITEMS = [
  "title",
  "text",
  "purpose",
  "out_of_scope",
  "in_scope",
  "supported_points",
  "discrepancies",
  "unindexed_files",
  "cron_jobs",
  "endpoints",
  "callers",
  "symbols",
  "names",
  "ranges",
  "files",
  "documents",
];
export const OMISSION_TARGETS = ["risk", "risk_file", "focus"];
export const OMISSION_REASONS = [
  "blank_title",
  "blank_reason",
  "no_files",
  "unknown_file",
  "duplicate",
  "ambiguous_line",
  "no_usable_line",
  "over_limit",
];
