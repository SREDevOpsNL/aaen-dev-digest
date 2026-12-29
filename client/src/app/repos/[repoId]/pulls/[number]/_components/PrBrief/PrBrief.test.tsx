import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { PrBriefView } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import blast from "../../../../../../../../messages/en/blast.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { Providers } from "@/lib/providers";
import { usePullDetail } from "@/lib/hooks";
import { OverviewTab } from "../OverviewTab";
import { apiError, fakeApi, gate, makeBrief, makeIntent, makePr, makeView, missingView } from "./test-fixtures";

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/pulls/482" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const onOpenTarget = vi.fn();
function renderTab(beside?: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief, blast, prReview }}>
      <Providers>
        <OverviewTab headSha="aaa111" prId="p1" prBody="Body" reviews={[]} onOpenTarget={onOpenTarget} openProblem={null} />
        {beside}
      </Providers>
    </NextIntlClientProvider>,
  );
}

const block = () => screen.getByRole("region", { name: "PR Brief" });
const POST = "POST /pulls/p1/brief";

describe("PR Brief block", () => {
  it("offers Generate when nothing is stored, shows the running state and then the brief", async () => {
    const running = gate();
    const api = fakeApi({
      "GET /pulls/p1/brief": missingView,
      [POST]: async () => {
        await running.wait;
        return makeView();
      },
    });
    const user = userEvent.setup();
    renderTab();

    const generate = await screen.findByRole("button", { name: "Generate brief" });
    expect(within(block()).getByText("Written from facts about the PR, not from its code. Lines show where to look.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Risk areas" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("brief-skeleton")).not.toBeInTheDocument();
    expect(api.count(POST)).toBe(0);

    await user.click(generate);
    expect(await screen.findByRole("button", { name: "Generating…" })).toBeDisabled();
    expect(within(block()).getByRole("status")).toHaveTextContent("Generating the brief");
    // Placeholders stand where the summary and the two lists will be.
    for (const name of ["PR Brief", "Risk areas", "Review focus"]) {
      expect(within(screen.getByRole("region", { name })).getByTestId("brief-skeleton")).toBeInTheDocument();
    }

    await act(async () => running.release());
    expect(await screen.findByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(screen.queryByTestId("brief-skeleton")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Risk areas" })).toHaveTextContent("Payment settings change");
    expect(screen.getByRole("region", { name: "Review focus" })).toHaveTextContent("src/big.ts:120");
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
    expect(api.count(POST)).toBe(1);
  });

  it("shows the brief's model, time, tokens and cost", async () => {
    fakeApi();
    renderTab();
    await screen.findByText("Adds a limiter to the public API.");
    const text = block().textContent!;
    expect(text).toContain("Model deepseek-flash");
    expect(text).toContain(`Generated ${new Date("2026-12-01T10:00:04.200Z").toLocaleString()}`);
    expect(text).toContain("took 4.2 s");
    expect(text).toContain("3100 tokens in, 420 out");
    expect(text).toContain("Cost $0.0012");
  });

  it("says cost unknown, never $0, when the provider reported none", async () => {
    fakeApi({ "GET /pulls/p1/brief": () => makeView({ brief: makeBrief({}, { cost_usd: null, demo: true }) }) });
    renderTab();
    expect(await screen.findByText("cost unknown")).toBeInTheDocument();
    expect(block().textContent).not.toContain("$0");
    expect(screen.getByText("Demo data")).toBeInTheDocument();
  });

  it("regenerates on one click, keeping the previous brief visible meanwhile", async () => {
    const running = gate();
    const api = fakeApi({
      [POST]: async () => {
        await running.wait;
        return makeView({ brief: makeBrief({ summary: "A newer summary." }) });
      },
    });
    const confirm = vi.spyOn(window, "confirm");
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: "Regenerate" }));
    expect(await screen.findByRole("button", { name: "Generating…" })).toBeDisabled();
    expect(screen.getByText("Adds a limiter to the public API.")).toBeInTheDocument();
    expect(screen.queryByTestId("brief-skeleton")).not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
    expect(api.count(POST)).toBe(1);
    await act(async () => running.release());
    expect(await screen.findByText("A newer summary.")).toBeInTheDocument();
  });

  it.each([
    ["files_not_loaded", 409, "No changed files are loaded for this PR."],
    ["snapshot_not_agreeing", 409, "The PR's files could not be matched to its latest commit."],
    ["freshness_not_confirmed", 409, "It could not be confirmed that the brief matches the stored files."],
    ["request_too_large", 422, "The PR is too large for the brief request."],
    ["rate_limited", 429, "Too many brief generations. Try again in a minute."],
    ["provider_error", 502, "The model provider request failed."],
    ["invalid_answer", 502, "The model answer was not usable."],
    ["timeout", 504, "The generation took too long."],
    ["internal_error", 500, "The brief could not be generated."],
  ])("explains %s, offers a retry and keeps the previous brief", async (code, status, message) => {
    const api = fakeApi({ [POST]: () => apiError(status, code, { snapshot_refreshed: false }) });
    const user = userEvent.setup();
    renderTab();
    await user.click(await screen.findByRole("button", { name: "Regenerate" }));

    const alert = await within(block()).findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(screen.getByText("Adds a limiter to the public API.")).toBeInTheDocument();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(api.count(POST)).toBe(2));
  });

  it("names the provider without a key and links to Settings", async () => {
    fakeApi({
      "GET /pulls/p1/brief": missingView,
      [POST]: () => apiError(422, "no_api_key", { snapshot_refreshed: false, provider: "openrouter" }),
    });
    const user = userEvent.setup();
    renderTab();
    await user.click(await screen.findByRole("button", { name: "Generate brief" }));
    const alert = await within(block()).findByRole("alert");
    expect(alert).toHaveTextContent("No API key is set for openrouter.");
    expect(screen.queryByTestId("brief-skeleton")).not.toBeInTheDocument();
    expect(within(alert).getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings/api-keys");
  });

  it("keeps a stale brief on screen with every reason and never regenerates it", async () => {
    const api = fakeApi({
      "GET /pulls/p1/brief": () =>
        makeView({
          stale: true,
          stale_reasons: ["snapshot_changed", "head_changed", "prompt_changed", "context_changed", "new_reason" as never],
        }),
    });
    renderTab();
    expect(await screen.findByText("Stale")).toBeInTheDocument();
    for (const reason of [
      "the stored files have changed since it was generated",
      "the PR has new commits",
      "the brief instructions have changed",
      "the title, description or file list has changed",
      "something it was generated from has changed",
    ]) {
      expect(screen.getByText(reason)).toBeInTheDocument();
    }
    expect(screen.getByText("Adds a limiter to the public API.")).toBeInTheDocument();
    // Nothing on a timer either.
    vi.useFakeTimers();
    await act(async () => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(api.count(POST)).toBe(0);
  });

  it("says when an intent is now available", async () => {
    fakeApi({ "GET /pulls/p1/brief": () => makeView({ intent_available: true }) });
    renderTab();
    expect(await screen.findByText("Intent is now available. Regenerate to include it.")).toBeInTheDocument();
  });

  it.each([
    ["succeeds", () => makeIntent()],
    ["fails", () => apiError(502, "provider_error")],
  ])("waits for the intent request until it %s, then reads the brief again", async (_name, outcome) => {
    const running = gate();
    const api = fakeApi({
      "GET /pulls/p1/brief": missingView,
      "GET /pulls/p1/intent": () => makeIntent({ state: "missing", analysis: null }),
      "POST /pulls/p1/intent": async () => {
        await running.wait;
        return outcome();
      },
    });
    renderTab();
    expect(await screen.findByRole("button", { name: "Waiting for intent…" })).toBeDisabled();
    const reads = api.count("GET /pulls/p1/brief");

    await act(async () => running.release());
    expect(await screen.findByRole("button", { name: "Generate brief" })).toBeEnabled();
    await vi.waitFor(() => expect(api.count("GET /pulls/p1/brief")).toBeGreaterThan(reads));
    expect(api.count(POST)).toBe(0);
  });

  it("lists risks with severity in text, files, and an explanation that expands", async () => {
    fakeApi();
    const user = userEvent.setup();
    renderTab();
    const risks = await screen.findByRole("region", { name: "Risk areas" });
    expect(within(risks).getByText("High")).toBeInTheDocument();
    const title = within(risks).getByRole("button", { name: /Payment settings change/ });
    expect(title).toHaveAttribute("aria-expanded", "false");
    expect(within(risks).queryByText("Check that no secret is committed.")).not.toBeInTheDocument();
    title.focus();
    await user.keyboard("{Enter}");
    expect(title).toHaveAttribute("aria-expanded", "true");
    expect(within(risks).getByText("Check that no secret is committed.")).toBeInTheDocument();

    await user.click(within(risks).getByRole("button", { name: "Open src/gone.ts" }));
    expect(onOpenTarget).toHaveBeenLastCalledWith({ file: "src/gone.ts", line: null, commit: null });
    screen.getByRole("button", { name: "Open src/big.ts at line 120" }).focus();
    await user.keyboard(" ");
    expect(onOpenTarget).toHaveBeenLastCalledWith({ file: "src/big.ts", line: 120, commit: "aaa111" });
  });

  it("says when no risk and no focus item remain, keeping the summary", async () => {
    fakeApi({ "GET /pulls/p1/brief": () => makeView({ brief: makeBrief({ risks: [], review_focus: [] }) }) });
    renderTab();
    expect(await screen.findByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.getByText("No review focus suggested.")).toBeInTheDocument();
    expect(screen.getByText("Adds a limiter to the public API.")).toBeInTheDocument();
  });

  it("lists inputs, cuts, omissions and the documents sent", async () => {
    const meta: Partial<PrBriefView["brief"] & object>["meta"] = makeBrief({}, {
      inputs: {
        files: { loaded: 100, total: 130 },
        intent: { status: "missing", reason: "not_generated" },
        blast: { status: "partial", reason: "index_partial" },
        issue: { status: "none", reason: null },
        documents: { status: "partial", reason: "skipped", sent: ["specs/limits.md", "docs/api.md"] },
      },
      cuts: [
        { part: "description", action: "shortened", item: null, count: null },
        { part: "issue", action: "shortened", item: "text", count: null },
        { part: "intent", action: "omitted", item: null, count: null },
        { part: "blast", action: "omitted", item: "callers", count: 4 },
        { part: "blast", action: "shortened", item: "names", count: null },
        { part: "documents", action: "skipped", item: "documents", count: 2 },
      ],
      omitted: [
        { target: "risk", reason: "no_files", count: 2 },
        { target: "risk_file", reason: "unknown_file", count: 3 },
        { target: "focus", reason: "over_limit", count: 1 },
      ],
    }).meta;
    fakeApi({ "GET /pulls/p1/brief": () => makeView({ brief: makeBrief({ meta }) }) });
    renderTab();
    const lines = async (name: string) =>
      within(await screen.findByRole("list", { name })).getAllByRole("listitem").map((li) => li.textContent);

    expect(await lines("What this brief was written from")).toEqual([
      "100 of 130 files loaded",
      "Intent: missing: not generated yet",
      "Blast radius: used in part: the index is partial",
      "Linked issue: none linked",
      "Documents: used in part: some did not fit or could not be used",
    ]);
    expect(await lines("Documents sent")).toEqual(["specs/limits.md", "docs/api.md"]);
    expect(await lines("Shortened or left out")).toEqual([
      "Description: shortened",
      "Linked issue: text shortened",
      "Intent: left out",
      "Blast radius: 4 callers left out",
      "Blast radius: long names shortened",
      "Documents: 2 documents skipped",
    ]);
    expect(await lines("Removed from the model's answer")).toEqual([
      "Risks removed: 2 · no known file left",
      "Files removed from risks: 3 · file not known",
      "Review focus items omitted: 1 · over the limit",
    ]);
  });

  it("shows HTML, Markdown and links of the model as inert text", async () => {
    const hostile = '<img src=x onerror="alert(1)"> **bold** [click](https://evil.example)';
    fakeApi({
      "GET /pulls/p1/brief": () =>
        makeView({
          brief: makeBrief({
            summary: hostile,
            risks: [{ kind: "k", title: `T ${hostile}`, explanation: `E ${hostile}`, severity: "low", file_refs: [hostile] }],
            review_focus: [{ file: "src/big.ts", line: 1, reason: `R ${hostile}` }],
          }),
        }),
    });
    const user = userEvent.setup();
    const { container } = renderTab();
    expect((await screen.findByText(hostile, { selector: "p" })).children).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: `▸ T ${hostile}` }));
    expect(screen.getByText(`E ${hostile}`).children).toHaveLength(0);
    expect(screen.getByText(`R ${hostile}`).children).toHaveLength(0);
    expect(screen.getByText(hostile, { selector: "button" }).children).toHaveLength(0);
    expect(container.querySelector("img, strong, a[href*='evil']")).toBeNull();
  });

  it("offers to load the updated files again when that failed (AC-108)", async () => {
    let down = false;
    const api = fakeApi({
      "GET /pulls/p1": () => (down ? apiError(500, "internal_error") : makePr()),
      [POST]: () => makeView({ snapshot_refreshed: true }),
    });
    const user = userEvent.setup();
    // The tab does not read the detail itself; the page does.
    function Detail() {
      usePullDetail("p1");
      return null;
    }
    renderTab(<Detail />);
    await screen.findByText("Adds a limiter to the public API.");
    await waitFor(() => expect(api.count("GET /pulls/p1")).toBe(1));
    down = true;
    await user.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(await within(block()).findByRole("alert", {}, { timeout: 4000 })).toHaveTextContent(
      "Couldn’t load the updated files.",
    );
    const loads = api.count("GET /pulls/p1");

    down = false;
    await user.click(within(block()).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(within(block()).queryByRole("alert")).not.toBeInTheDocument());
    expect(api.count("GET /pulls/p1")).toBe(loads + 1);
    expect(api.count(POST)).toBe(1);
  });

  it("offers a retry, not Generate, when the brief cannot be read", async () => {
    const api = fakeApi({ "GET /pulls/p1/brief": () => apiError(404, "not_found") });
    renderTab();
    expect(await screen.findByText("Couldn’t load the brief.", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();
    expect(api.count(POST)).toBe(0);
  });
});
