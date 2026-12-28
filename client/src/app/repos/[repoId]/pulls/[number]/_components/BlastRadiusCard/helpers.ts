import type { BlastRadiusResponse, ChangedSymbol } from "@devdigest/shared";

const REASONS = ["flag_off", "no_data", "index_failed", "index_partial", "no_pr_files", "stale_pr_files"];

export function blastReason(reason: string | null): string {
  return reason && REASONS.includes(reason) ? reason : "unknown";
}

/** Nothing usable came from the index, as opposed to data with gaps. */
export function blastUnavailable(blast: BlastRadiusResponse): boolean {
  return blast.degraded && blast.reason !== "index_partial";
}

export function isPartial(blast: BlastRadiusResponse): boolean {
  return blast.reason === "index_partial" || blast.index?.status === "partial";
}

export function cronJobCount(blast: BlastRadiusResponse): number {
  return new Set(blast.downstream.flatMap((d) => d.crons_affected)).size;
}

export function downstreamOf(blast: BlastRadiusResponse, symbol: ChangedSymbol) {
  return blast.downstream.find((d) => d.file === symbol.file && d.symbol === symbol.name);
}
