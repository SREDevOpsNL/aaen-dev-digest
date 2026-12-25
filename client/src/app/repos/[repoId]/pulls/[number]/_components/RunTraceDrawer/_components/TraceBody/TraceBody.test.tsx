import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/runs.json";
import { TraceBody } from "./TraceBody";

const trace = (assembly: Partial<RunTrace["prompt_assembly"]>): RunTrace => ({
  config: { agent: "API Contract Reviewer", version: "1", provider: "openrouter", model: "m", pr: 482, source: "local" },
  stats: { duration_ms: 1000, tokens_in: 1200, tokens_out: 300, cost_usd: null, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills: null, memory: null, specs: null, user: "Review PR #482", ...assembly },
  tool_calls: [],
  raw_output: "{}",
  memory_pulled: [],
  specs_read: [],
  log: [],
});

function renderBody(t: RunTrace) {
  render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <TraceBody trace={t} findings={[]} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByText("Prompt assembly")); // the section starts collapsed
}

const promptRow = (label: string) => screen.getByText(label).parentElement!;

afterEach(cleanup);

describe("TraceBody prompt assembly", () => {
  it("shows the Skills block with its own token count, and no count on the other blocks", () => {
    renderBody(trace({ skills: "<untrusted source=\"skill-0\">### breaking-change</untrusted>", skills_tokens: 312 }));
    expect(promptRow("Skills (dynamic)")).toHaveTextContent("~312 tokens");
    expect(promptRow("System")).not.toHaveTextContent("tokens");
    expect(promptRow("User / diff (dynamic)")).not.toHaveTextContent("tokens");
    expect(screen.getAllByText(/~\d+ tokens?/)).toHaveLength(1);
  });

  it("shows no Skills block when no skill was sent", () => {
    renderBody(trace({ skills: null, skills_tokens: null }));
    expect(screen.queryByText("Skills (dynamic)")).not.toBeInTheDocument();
  });

  it("shows the Skills block without a count for traces written before the count existed", () => {
    renderBody(trace({ skills: "### legacy" }));
    expect(promptRow("Skills (dynamic)")).not.toHaveTextContent("tokens");
  });
});

describe("TraceBody project context", () => {
  it("has a Project Context section inside Prompt assembly", () => {
    renderBody(trace({}));
    expect(screen.getByRole("region", { name: "Project Context" })).toHaveTextContent("No project context attached");
    // Collapsing Prompt assembly takes the section with it.
    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.queryByRole("region", { name: "Project Context" })).not.toBeInTheDocument();
  });

  it("hands the trace's record and sent text to the section", () => {
    vi.stubGlobal("fetch", async () => new Response("[]"));
    const block = '<untrusted source="spec-0">\nthe spec\n</untrusted>';
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
          <TraceBody
            trace={{
              ...trace({ specs: block }),
              project_context: {
                budget_tokens: 8000,
                document_budget_tokens: 4000,
                included_tokens: 12,
                skipped_tokens: 0,
                model_calls: 1,
                docs: [{ repo_id: "r1", path: "specs/a.md", commit_sha: "abcdef0123", content_sha256: "h", tokens: 12, source: "agent", status: "included" }],
              },
            }}
            findings={[]}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("Prompt assembly"));
    fireEvent.click(screen.getByRole("button", { name: "Open the text of specs/a.md" }));
    expect(document.querySelector("pre")!.textContent).toBe(block);
    vi.unstubAllGlobals();
  });
});
