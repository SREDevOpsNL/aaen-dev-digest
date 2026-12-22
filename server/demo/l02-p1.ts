import { buildApp } from "../src/app.js";
import { MockEmbedder, MockGitClient, MockLLMProvider, MockSecretsProvider } from "../src/adapters/mocks.js";
import { seed } from "../src/db/seed.js";
import { EXPERIMENT_FIXTURES } from "../src/db/seed-fixtures.js";
import { loadConfig } from "../src/platform/config.js";
import type { RepoIntel } from "../src/modules/repo-intel/types.js";
import { startPg } from "../test/helpers/pg.js";

const source = [
  "export function getUser(id: string) {",
  "  const user = db.users.find(id);",
  "  if (!user) throw new NotFoundError(\"User not found\");",
  "  return user;",
  "}",
  "export function getOrder(id: string) {",
  "  const order = db.orders.find(id);",
  "  if (!order) throw new NotFoundError(\"Order not found\");",
  "  return order;",
  "}",
  "export function getInvoice(id: string) {",
  "  const invoice = db.invoices.find(id);",
  "  if (!invoice) throw new NotFoundError(\"Invoice not found\");",
  "  return invoice;",
  "}",
].join("\n");
const candidates = [
  { category: "errors", rule: "Throw NotFoundError for missing records", rationale: "Lookup helpers throw on absent rows.", evidence_line: 3, evidence_snippet: "  if (!user) throw new NotFoundError(\"User not found\");" },
  { category: "structure", rule: "Keep lookup helpers in the API module", rationale: "Lookup helpers share a module.", evidence_line: 6, evidence_snippet: "export function getOrder(id: string) {" },
  { category: "errors", rule: "Return a typed error for missing invoices", rationale: "Missing invoices use NotFoundError.", evidence_line: 11, evidence_snippet: "  if (!invoice) throw new NotFoundError(\"Invoice not found\");" },
].map((c) => ({ ...c, evidence_path: "src/api/users.ts", occurrences: 3, confidence: 0.9 }));
const fixturePr = EXPERIMENT_FIXTURES.find((fixture) => fixture.number === 501);
if (!fixturePr) throw new Error("Missing seeded PR #501");
const diff = fixturePr.files.map((file) => [
  "diff --git a/" + file.path + " b/" + file.path,
  "--- a/" + file.path,
  "+++ b/" + file.path,
  file.patch,
].join(String.fromCharCode(10))).join(String.fromCharCode(10));
const review = { verdict: "approve", summary: "Fixture review completed with the linked Skill.", score: 100, findings: [] };
const pg = await startPg();
let app: Awaited<ReturnType<typeof buildApp>> | undefined;
try {
  await seed(pg.handle.db, { experimentFixtures: true });
  const fixtures = { structured: review, structuredBySchema: { ConventionExtraction: { candidates }, Intent: fixturePr.intent.analysis }, providerCostUsd: 0, costUsd: 0 };
  const config = loadConfig({ ...process.env, NODE_ENV: "test", DATABASE_URL: pg.url } as NodeJS.ProcessEnv);
  app = await buildApp({
    config: { ...config, apiHost: "127.0.0.1" },
    db: pg.handle.db,
    overrides: {
      secrets: new MockSecretsProvider(),
      embedder: new MockEmbedder(),
      git: new MockGitClient({ files: { "src/api/users.ts": source }, diff }),
      repoIntel: { getConventionSamples: async () => ["src/api/users.ts"] } as unknown as RepoIntel,
      llm: {
        openai: new MockLLMProvider("openai", fixtures),
        anthropic: new MockLLMProvider("anthropic", fixtures),
        openrouter: new MockLLMProvider("openrouter", fixtures),
      },
    },
  });
  await app.listen({ port: config.apiPort, host: "127.0.0.1" });
  console.log("L02 FIXTURE DEMO API, no provider credentials");
  const close = async () => { await app?.close(); await pg.stop(); process.exit(0); };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
} catch (error) {
  await app?.close();
  await pg.stop();
  throw error;
}
