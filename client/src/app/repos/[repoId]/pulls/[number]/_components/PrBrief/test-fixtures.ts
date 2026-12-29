/** Data and a fake API for the tests of the PR page. No request leaves the process. */
import { vi } from "vitest";
import type {
  BlastRadiusResponse,
  PrBrief,
  PrBriefView,
  PrDetail,
  PrIntentView,
  ReviewRecord,
} from "@devdigest/shared";

/** `count` added lines from line 1, over the size that starts collapsed when large. */
export const addedPatch = (count: number) =>
  [`@@ -0,0 +1,${count} @@`, ...Array.from({ length: count }, (_, i) => `+row ${i + 1}`)].join("\n");

export function makePr(overrides: Partial<PrDetail> = {}): PrDetail {
  return {
    id: "p1",
    number: 482,
    title: "Add rate limiting",
    author: "octo",
    branch: "feat/limit",
    base: "main",
    head_sha: "aaa111",
    additions: 251,
    deletions: 0,
    files_count: 2,
    status: "open",
    body: "The description of the PR",
    files: [
      { path: "src/big.ts", additions: 250, deletions: 0, patch: addedPatch(250) },
      { path: "src/config.ts", additions: 1, deletions: 0, patch: addedPatch(1) },
    ],
    commits: [],
    ...overrides,
  };
}

export function makeBrief(overrides: Partial<PrBrief> = {}, meta: Partial<PrBrief["meta"]> = {}): PrBrief {
  return {
    summary: "Adds a limiter to the public API.",
    risks: [
      {
        kind: "security",
        title: "Payment settings change",
        explanation: "Check that no secret is committed.",
        severity: "high",
        file_refs: ["src/config.ts", "src/gone.ts"],
      },
    ],
    review_focus: [{ file: "src/big.ts", line: 120, reason: "How a client is identified." }],
    meta: {
      snapshot_sha: "aaa111",
      prompt_version: 1,
      fingerprint: "f1",
      started_at: "2026-12-01T10:00:00.000Z",
      finished_at: "2026-12-01T10:00:04.200Z",
      provider: "openrouter",
      model: "deepseek-flash",
      tokens_in: 3100,
      tokens_out: 420,
      cost_usd: 0.0012,
      inputs: {
        files: { loaded: 2, total: 2 },
        intent: { status: "used", reason: null },
        blast: { status: "used", reason: null },
        issue: { status: "none", reason: null },
        documents: { status: "none", reason: null, sent: [] },
      },
      cuts: [],
      omitted: [],
      demo: false,
      ...meta,
    },
    ...overrides,
  };
}

export function makeView(overrides: Partial<PrBriefView> = {}): PrBriefView {
  return {
    state: "ready",
    brief: makeBrief(),
    stale: false,
    stale_reasons: [],
    intent_available: false,
    snapshot_sha: "aaa111",
    snapshot_refreshed: false,
    ...overrides,
  };
}

export const missingView = () => makeView({ state: "missing", brief: null });

export function makeBlast(overrides: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse {
  return {
    changed_symbols: [
      { name: "rateLimit", file: "src/big.ts", kind: "function" },
      { name: "config", file: "src/config.ts", kind: "const" },
    ],
    downstream: [
      {
        symbol: "rateLimit",
        file: "src/big.ts",
        callers: [{ name: "webhooks", file: "src/api.ts", line: 7, is_test: false }],
        callers_total: 3,
        endpoints_affected: ["POST /hooks"],
        crons_affected: ["nightly", "hourly"],
      },
      {
        symbol: "config",
        file: "src/config.ts",
        callers: [],
        callers_total: 0,
        endpoints_affected: [],
        crons_affected: ["nightly"],
      },
    ],
    summary: "",
    endpoints_affected: ["POST /hooks"],
    endpoints_in_changed_files: [],
    totals: { symbols: 2, callers: 3, test_callers: 0, caller_files: 1, endpoints: 1 },
    truncated: false,
    files_not_indexed: [],
    pr_files_incomplete: false,
    index: { status: "full", sha: "aaa111", updated_at: "2026-12-01T09:00:00.000Z" },
    degraded: false,
    reason: null,
    elapsed_ms: 3,
    ...overrides,
  };
}

export function makeIntent(overrides: Partial<PrIntentView> = {}): PrIntentView {
  return {
    pr_id: "p1",
    state: "ready",
    stale: false,
    stale_reasons: [],
    analysis: {
      claimed_purpose: "Stop abuse of the API",
      supported_points: [],
      discrepancies: [],
      in_scope: [],
      out_of_scope: [],
      confidence: "medium",
      unverified_statements: [],
    },
    head_sha: "aaa111",
    current_head_sha: "aaa111",
    linked_issue: null,
    evidence: null,
    provider: "openrouter",
    model: "m",
    derived_at: "2026-12-01T09:00:00.000Z",
    tokens_in: 1,
    tokens_out: 1,
    provider_cost_usd: null,
    last_error: null,
    last_attempt_at: null,
    ...overrides,
  };
}

export function makeReview(overrides: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id: "rv1",
    pr_id: "p1",
    agent_id: "ag1",
    run_id: "run1",
    agent_name: "Security Reviewer",
    kind: "review",
    verdict: "request_changes",
    summary: "A review summary",
    score: 42,
    cost_usd: null,
    model: "m",
    created_at: "2026-12-01T09:00:00.000Z",
    findings: [],
    ...overrides,
  };
}

/** Holds a response back until `release` is called. */
export function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  return { wait, release };
}

export interface FakeReply {
  status: number;
  body: unknown;
}
type Route = () => unknown | Promise<unknown>;

export const apiError = (status: number, code: string, details: Record<string, unknown> = {}): FakeReply => ({
  status,
  body: { error: { code, message: `server says ${code}`, details } },
});

const isReply = (value: unknown): value is FakeReply =>
  // A PR detail also has `status` and `body`, but its status is a word.
  typeof value === "object" && value !== null && "body" in value && typeof (value as FakeReply).status === "number";

/**
 * Stub `fetch`. `routes` is keyed by "METHOD /path" and may be changed during a
 * test; anything else answers with an empty list. `calls` records every request.
 */
export function fakeApi(initial: Record<string, Route> = {}) {
  const routes: Record<string, Route> = {
    "GET /repos": () => [{ id: "r1", full_name: "acme/payments-api" }],
    "GET /repos/r1/pulls": () => [makePr()],
    "GET /pulls/p1": () => makePr(),
    "GET /pulls/p1/brief": () => makeView(),
    "GET /pulls/p1/blast-radius": () => makeBlast(),
    "GET /pulls/p1/intent": () => makeIntent(),
    ...initial,
  };
  const calls: string[] = [];
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const call = `${init?.method ?? "GET"} ${url.pathname}`;
    calls.push(call);
    urls.push(`${input} ${String(init?.body ?? "")}`);
    const value = await (routes[call] ?? (() => []))();
    const reply = isReply(value) ? value : { status: 200, body: value };
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });
  return { routes, calls, urls, count: (call: string) => calls.filter((c) => c === call).length };
}
