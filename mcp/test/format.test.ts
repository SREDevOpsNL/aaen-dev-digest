import { describe, expect, it } from 'vitest';
import type { FindingRecord } from '@devdigest/shared';
import { MAX_FINDINGS, capFindings, fullFinding, shortFinding, truncate } from '../src/format.js';
import { finding } from './helpers.js';

describe('finding caps', () => {
  it('sorts by severity before cutting to 20, so a CRITICAL listed last is returned first', () => {
    const findings = [
      ...Array.from({ length: 24 }, (_, i) => finding(i + 1, i % 2 ? 'WARNING' : 'SUGGESTION')),
      finding(25, 'CRITICAL'),
    ] as FindingRecord[];
    const capped = capFindings(findings, shortFinding);
    expect(capped.findings).toHaveLength(MAX_FINDINGS);
    expect(capped.findings[0]).toMatchObject({ severity: 'CRITICAL', title: 'Finding 25' });
    expect(capped.findings.slice(1, 13).every((f) => f.severity === 'WARNING')).toBe(true);
    expect(capped.findings_total).toBe(25);
    expect(capped.severity_counts).toEqual({ CRITICAL: 1, WARNING: 12, SUGGESTION: 12 });
    expect(capped.truncated).toBe(true);
  });

  it('does not mark a short list as truncated', () => {
    const capped = capFindings([finding(1, 'WARNING')] as FindingRecord[], shortFinding);
    expect(capped).toMatchObject({ findings_total: 1, truncated: false });
  });

  it('cuts rationale and suggestion to 400 characters and reports dismissal', () => {
    const long = 'x'.repeat(1000);
    const full = fullFinding(finding(1, 'WARNING', { rationale: long, suggestion: long, dismissed_at: '2026-12-22' }) as FindingRecord);
    expect(full.rationale).toHaveLength(400);
    expect(full.rationale.endsWith('…')).toBe(true);
    expect(full.suggestion).toHaveLength(400);
    expect(full.dismissed).toBe(true);
    expect(truncate('short')).toBe('short');
  });
});
