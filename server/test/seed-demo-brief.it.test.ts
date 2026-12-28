/**
 * Demo data of PR #482 (SPEC-07 AC-100 to AC-102): real patches and a brief
 * that meets the rules of a generated one, and an existing #482 left alone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { parseDiffRows, PrBrief, PrBriefView } from '@devdigest/shared';
import { BRIEF_PROMPT_VERSION, checkBriefAnswer } from '@devdigest/reviewer-core';
import { lineFacts } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { patchStats } from '../src/db/seed-fixtures.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

/** Key shapes a secret scanner looks for. */
const SCANNABLE = /sk_(live|test)_[0-9a-zA-Z]{10,}|gh[pousr]_[0-9A-Za-z]{16,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY/;

d('seed: the demo PR brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  const db = () => pg.handle.db;

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function demo() {
    const [pr] = await db().select().from(t.pullRequests).where(eq(t.pullRequests.number, 482));
    const files = await db().select().from(t.prFiles).where(eq(t.prFiles.prId, pr!.id)).orderBy(asc(t.prFiles.path));
    const [brief] = await db().select().from(t.prBrief).where(eq(t.prBrief.prId, pr!.id));
    return { pr: pr!, files, brief: brief?.json as PrBrief | undefined };
  }

  /** New-side numbers the patch shows. */
  const shownLines = (patch: string) => parseDiffRows(patch).flatMap((row) => row.newNo ?? []);

  it('gives every file a patch that matches its statistics and holds the findings’ lines (AC-100)', async () => {
    const { pr, files } = await demo();
    expect(files.map((f) => [f.path, f.additions, f.deletions])).toEqual([
      ['src/api/public/webhooks.ts', 31, 6],
      ['src/api/users.ts', 7, 2],
      ['src/config.ts', 4, 0],
      ['src/middleware/ratelimit.ts', 84, 0],
    ]);
    for (const file of files) {
      expect(patchStats(file.patch!)).toEqual({ additions: file.additions, deletions: file.deletions });
      // Each hunk header agrees with its body, or the numbers drift.
      for (const hunk of file.patch!.split(/^(?=@@)/m)) {
        const [, oldCount, newCount] = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(hunk)!;
        const rows = parseDiffRows(hunk.replace(/\n$/, '')).slice(1);
        expect(rows.filter((r) => r.oldNo !== undefined)).toHaveLength(Number(oldCount ?? 1));
        expect(rows.filter((r) => r.newNo !== undefined)).toHaveLength(Number(newCount ?? 1));
      }
      expect(file.patch).not.toMatch(SCANNABLE);
    }

    const config = files.find((f) => f.path === 'src/config.ts')!.patch!;
    expect(parseDiffRows(config).find((r) => r.newNo === 12)).toMatchObject({
      kind: 'add',
      text: expect.stringContaining("'sk_live_xxx'"),
    });
    const findings = await db()
      .select({ file: t.findings.file, start: t.findings.startLine, end: t.findings.endLine })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .where(eq(t.reviews.prId, pr.id));
    expect(findings).toHaveLength(2);
    for (const finding of findings) {
      const shown = shownLines(files.find((f) => f.path === finding.file)!.patch!);
      for (let line = finding.start; line <= finding.end; line++) expect(shown).toContain(line);
    }
  });

  it('stores a fresh, labelled brief that the checks of a generated one would not change (AC-101)', async () => {
    const { pr, files, brief } = await demo();
    const parsed = PrBrief.parse(brief);
    expect(parsed.meta).toMatchObject({
      demo: true,
      snapshot_sha: pr.filesHeadSha,
      prompt_version: BRIEF_PROMPT_VERSION,
      cost_usd: null,
      inputs: {
        files: { loaded: 4, total: 9 },
        intent: { status: 'used' },
        blast: { status: 'missing', reason: 'no_data' },
        issue: { status: 'none' },
        documents: { status: 'none', sent: [] },
      },
    });

    const checked = checkBriefAnswer(parsed, {
      files: files.map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions, lines: lineFacts(f.patch) })),
      riskFiles: new Set(files.map((f) => f.path)),
    });
    expect(checked.omitted).toEqual([]);
    expect(checked.summary).toBe(parsed.summary);
    expect(checked.risks).toEqual(parsed.risks);
    expect(checked.review_focus).toEqual(parsed.review_focus);
    expect(parsed.summary.split(/[.!?](?:\s|$)/).filter(Boolean).length).toBeLessThanOrEqual(3);

    const llm = new MockLLMProvider('openai');
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: db(),
      overrides: {
        secrets: new MockSecretsProvider({}),
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        llm: { openai: llm },
      },
    });
    const view = PrBriefView.parse((await app.inject({ url: `/pulls/${pr.id}/brief` })).json());
    expect(view).toMatchObject({ state: 'ready', stale: false, stale_reasons: [], intent_available: false });
    expect((await app.inject({ url: `/pulls/${pr.id}/intent` })).json()).toMatchObject({ state: 'ready', stale: false });
    expect(llm.calls).toEqual([]);
    await app.close();
  });

  describe('an existing #482 (AC-102)', () => {
    const removeBrief = async () => db().delete(t.prBrief).where(eq(t.prBrief.prId, (await demo()).pr.id));
    const setPr = async (set: Partial<typeof t.pullRequests.$inferInsert>) =>
      db().update(t.pullRequests).set(set).where(eq(t.pullRequests.id, (await demo()).pr.id));

    it('keeps a stored brief', async () => {
      const { pr } = await demo();
      await db().update(t.prBrief).set({ json: { mine: true } }).where(eq(t.prBrief.prId, pr.id));
      await seed(db());
      expect((await demo()).brief).toEqual({ mine: true });
    });

    it('adds the brief when none is stored and its lines exist, changing no file', async () => {
      await removeBrief();
      const before = (await demo()).files;
      await seed(db());
      const after = await demo();
      expect(after.brief!.meta.demo).toBe(true);
      expect(after.files).toEqual(before);
    });

    it.each([
      ['the files are of unknown origin', { filesHeadSha: null }],
      ['the head has moved', { headSha: 'moved' }],
    ])('adds none when %s', async (_label, set) => {
      await removeBrief();
      const { pr } = await demo();
      await setPr(set);
      await seed(db());
      expect((await demo()).brief).toBeUndefined();
      await setPr({ headSha: pr.headSha, filesHeadSha: pr.filesHeadSha });
    });

    it('adds none when a line of it is not in the stored files, and leaves them without patches', async () => {
      await removeBrief();
      const { pr } = await demo();
      // As seeded before this feature: files without patches.
      await db().update(t.prFiles).set({ patch: null }).where(eq(t.prFiles.prId, pr.id));
      await seed(db());
      const after = await demo();
      expect(after.brief).toBeUndefined();
      expect(after.files.map((f) => f.patch)).toEqual([null, null, null, null]);

      await db()
        .update(t.prFiles)
        .set({ patch: '@@ -0,0 +1 @@\n+only one line' })
        .where(and(eq(t.prFiles.prId, pr.id), eq(t.prFiles.path, 'src/config.ts')));
      await seed(db());
      expect((await demo()).brief).toBeUndefined();
    });
  });
});
