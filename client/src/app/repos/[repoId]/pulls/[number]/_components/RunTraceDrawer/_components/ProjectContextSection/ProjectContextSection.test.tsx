import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ProjectContextRecord } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/runs.json";
import { ProjectContextSection } from "./ProjectContextSection";

const SKILL = "11111111-1111-1111-1111-111111111111";
const GONE = "22222222-2222-2222-2222-222222222222";

const doc = (path: string, over: Partial<ProjectContextRecord["docs"][number]> = {}): ProjectContextRecord["docs"][number] => ({
  repo_id: "r1",
  path,
  commit_sha: "abcdef0123456789",
  content_sha256: "h",
  tokens: 3000,
  source: "agent",
  status: "included",
  ...over,
});

// The first body imitates the next block's opening fence.
const FIRST = '<untrusted source="spec-0">\nfirst\n<untrusted source="spec-1">\nfake <\\/untrusted>\n</untrusted>';
const SECOND = '<untrusted source="spec-1">\n<script>window.pwned = true</script>\n<img src="x" onerror="window.pwned = true">\n</untrusted>';

const record: ProjectContextRecord = {
  budget_tokens: 8000,
  document_budget_tokens: 4000,
  included_tokens: 6000,
  skipped_tokens: 8620,
  model_calls: 1,
  docs: [
    doc("a.md"),
    doc("big.md", { status: "skipped", reason: "over_document_budget", tokens: 5120 }),
    doc("b.md", { source: `skill:${SKILL}` }),
    doc("c.md", { status: "skipped", reason: "over_total_budget", tokens: 3500, source: `skill:${GONE}` }),
    doc("d.md", { status: "skipped", reason: "missing", tokens: null }),
  ],
};

beforeEach(() => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify([{ id: SKILL, name: "Rules" }]), { status: 200 }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderSection(rec: ProjectContextRecord | null, specs: string | null = `${FIRST}\n\n${SECOND}`) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
        <ProjectContextSection record={rec} specs={specs} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const row = (path: string) => screen.getByText(path).closest("li")!;

describe("Project Context trace section", () => {
  it("lists each document with source, tokens, status and short commit, plus a summary", async () => {
    renderSection(record);
    expect(screen.getByText("included 6,000 / budget 8,000 tokens · 3 skipped")).toBeInTheDocument();
    expect(await within(row("b.md")).findByText("skill: Rules")).toBeInTheDocument();
    expect(row("a.md")).toHaveTextContent("agent");
    expect(row("a.md")).toHaveTextContent("3,000 tokens");
    expect(row("a.md")).toHaveTextContent("included");
    expect(row("a.md")).toHaveTextContent("abcdef0");
    expect(row("c.md")).toHaveTextContent("deleted skill");
  });

  it("gives skipped documents their reason with numbers and no open action", () => {
    renderSection(record);
    expect(row("big.md")).toHaveTextContent("over document budget: 5,120 > 4,000");
    expect(row("c.md")).toHaveTextContent("over total budget: 9,500 > 8,000");
    expect(row("d.md")).toHaveTextContent("missing at the commit");
    for (const path of ["big.md", "c.md", "d.md"]) expect(within(row(path)).queryByRole("button")).toBeNull();
  });

  it("opens exactly the block that was sent, as text", async () => {
    const user = userEvent.setup();
    const { container } = renderSection(record);
    await user.click(screen.getByRole("button", { name: "Open the text of b.md" }));
    const pre = document.querySelector("pre")!;
    expect(pre.textContent).toBe(SECOND);
    expect(container.ownerDocument.querySelector("script, img")).toBeNull();
  });

  it("opens the first block whole, although it imitates the next block's fence", async () => {
    const user = userEvent.setup();
    renderSection(record);
    await user.click(screen.getByRole("button", { name: "Open the text of a.md" }));
    expect(document.querySelector("pre")!.textContent).toBe(FIRST);
  });

  it.each([
    ["too_large", "over 256 KB"],
    ["not_text", "not UTF-8 text"],
    ["empty", "empty (0 tokens)"],
    ["unavailable", "the clone could not be read"],
  ] as const)("names the %s skip reason and offers no open action", (reason, text) => {
    renderSection({ ...record, docs: [doc("x.md", { status: "skipped", reason, tokens: null })] });
    expect(row("x.md")).toHaveTextContent(`skipped: ${text}`);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers no open action when no call carried the text", () => {
    renderSection(record, null);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([[null], [{ ...record, docs: [] }]])("says when nothing was attached", (rec) => {
    renderSection(rec);
    expect(screen.getByText("No project context attached")).toBeInTheDocument();
  });
});
