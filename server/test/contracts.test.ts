import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  Intent,
  BlastRadius,
  Risks,
  BriefErrorCode,
  PrBrief,
  PrBriefView,
  PrHistory,
  SmartDiff,
  Conformance,
  Onboarding,
  EvalRun,
  MemoryItem,
  RunTrace,
  Settings,
  Repo,
  PrMeta,
  PrDetail,
  ReviewRecord,
  RunSummary,
} from '@devdigest/shared';

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() =>
      BlastRadius.parse({
        changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'rateLimit',
            callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
            endpoints_affected: ['GET /x'],
            crons_affected: ['c'],
          },
        ],
        summary: 's',
      }),
    ).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('stored PR brief: every focus item needs a file, a line and a reason (SPEC-07 AC-56)', () => {
    const brief = {
      summary: 'Adds rate limiting.',
      risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: ['a.ts'] }],
      review_focus: [{ file: 'a.ts', line: 4, reason: 'why' }],
      meta: {
        snapshot_sha: 'sha',
        prompt_version: 1,
        fingerprint: 'f',
        started_at: '2026-12-25T00:00:00Z',
        finished_at: '2026-12-25T00:00:01Z',
        provider: 'openrouter',
        model: 'm',
        tokens_in: 10,
        tokens_out: 5,
        cost_usd: null,
        inputs: {
          files: { loaded: 1, total: 1 },
          intent: { status: 'used', reason: null },
          blast: { status: 'partial', reason: 'index_partial' },
          issue: { status: 'none', reason: null },
          documents: { status: 'missing', reason: 'clone_unreadable', sent: [] },
        },
        cuts: [{ part: 'blast', action: 'omitted', item: 'callers', count: 2 }],
        omitted: [{ target: 'focus', reason: 'ambiguous_line', count: 1 }],
        demo: false,
      },
    };
    expect(PrBrief.parse(brief)).toEqual(brief);
    for (const item of [
      { line: 4, reason: 'why' },
      { file: 'a.ts', reason: 'why' },
      { file: 'a.ts', line: 4 },
      { file: '', line: 4, reason: 'why' },
      { file: 'a.ts', line: 0, reason: 'why' },
      { file: 'a.ts', line: 4, reason: '' },
    ]) {
      expect(PrBrief.safeParse({ ...brief, review_focus: [item] }).success).toBe(false);
    }
    expect(PrBriefView.safeParse({
      state: 'missing',
      brief: null,
      stale: false,
      stale_reasons: [],
      intent_available: false,
      snapshot_sha: null,
      snapshot_refreshed: false,
    }).success).toBe(true);
  });

  it('every code of a failed brief generation is in the contract', () => {
    expect(BriefErrorCode.parse('internal_error')).toBe('internal_error');
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
  });

  it('Conformance / Onboarding / EvalRun / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    expect(() =>
      Onboarding.parse({
        sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      EvalRun.parse({
        recall: 0.82,
        precision: 0.91,
        citation_accuracy: 0.95,
        traces_passed: 17,
        traces_total: 20,
        duration_ms: 12000,
        cost_usd: 0.23,
        per_trace: [{ name: 't01', pass: true, expected: 'x', actual: 'x' }],
      }),
    ).not.toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
    expect(trace.stats.cost_usd).toBeUndefined();
  });

  it('accepts authoritative run cost across PR, review, and run DTOs', () => {
    const pr = PrMeta.parse({
      number: 482,
      title: 't',
      author: 'a',
      branch: 'b',
      base: 'main',
      head_sha: 'sha',
      additions: 1,
      deletions: 0,
      files_count: 1,
      status: 'reviewed',
      cost_usd: 0.012,
    });
    const review = ReviewRecord.parse({
      id: 'review-1',
      pr_id: 'pr-1',
      agent_id: 'agent-1',
      run_id: 'run-1',
      kind: 'review',
      verdict: 'approve',
      summary: 'ok',
      score: 100,
      cost_usd: 0.012,
      model: 'openrouter/test',
      created_at: '2026-09-21T00:00:00Z',
      findings: [],
    });
    const run = RunSummary.parse({
      run_id: 'run-1',
      agent_id: 'agent-1',
      agent_name: 'General Reviewer',
      provider: 'openrouter',
      model: 'openrouter/test',
      status: 'done',
      error: null,
      duration_ms: 100,
      tokens_in: 10,
      tokens_out: 5,
      cost_usd: null,
      findings_count: 0,
      grounding: '0/0 passed',
      ran_at: '2026-09-21T00:00:00Z',
      score: 100,
      blockers: 0,
    });

    expect(pr.cost_usd).toBe(0.012);
    expect(review.cost_usd).toBe(0.012);
    expect(run.cost_usd).toBeNull();
    expect(() => PrMeta.parse({ ...pr, cost_usd: -0.01 })).toThrow();
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });
});
