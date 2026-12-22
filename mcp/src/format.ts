import type { FindingRecord, Severity } from '@devdigest/shared';

/**
 * Projections that keep tool results small. Findings are sorted by severity
 * before any cut, so a CRITICAL is never lost behind twenty suggestions, and
 * the totals always describe the full set.
 */

export const MAX_FINDINGS = 20;
export const MAX_TEXT = 400;

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

export type SeverityCounts = Record<Severity, number>;

export function truncate(text: string, max = MAX_TEXT): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function sortFindings<F extends Pick<FindingRecord, 'severity' | 'file' | 'start_line'>>(findings: F[]): F[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.file.localeCompare(b.file) ||
      a.start_line - b.start_line,
  );
}

export function severityCounts(findings: Pick<FindingRecord, 'severity'>[]): SeverityCounts {
  const counts: SeverityCounts = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export interface ShortFinding {
  severity: Severity;
  title: string;
  file: string;
  start_line: number;
}

export interface FullFinding extends ShortFinding {
  end_line: number;
  rationale: string;
  suggestion: string | null;
  dismissed: boolean;
}

export function shortFinding(f: FindingRecord): ShortFinding {
  return { severity: f.severity, title: truncate(f.title), file: f.file, start_line: f.start_line };
}

export function fullFinding(f: FindingRecord): FullFinding {
  return {
    ...shortFinding(f),
    end_line: f.end_line,
    rationale: truncate(f.rationale),
    suggestion: f.suggestion ? truncate(f.suggestion) : null,
    dismissed: f.dismissed_at !== null,
  };
}

export interface CappedFindings<T> {
  findings_total: number;
  severity_counts: SeverityCounts;
  findings: T[];
  /** True when the list was cut to MAX_FINDINGS. */
  truncated: boolean;
}

export function capFindings<T>(findings: FindingRecord[], project: (f: FindingRecord) => T): CappedFindings<T> {
  const sorted = sortFindings(findings);
  return {
    findings_total: findings.length,
    severity_counts: severityCounts(findings),
    findings: sorted.slice(0, MAX_FINDINGS).map(project),
    truncated: sorted.length > MAX_FINDINGS,
  };
}
