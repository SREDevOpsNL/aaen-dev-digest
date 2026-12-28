import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReviewRecord } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import blast from "../../../../../../../../messages/en/blast.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { Providers } from "@/lib/providers";
import { OverviewTab } from "./OverviewTab";
import { fakeApi, makeReview } from "../PrBrief/test-fixtures";

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/pulls/482" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderTab(reviews: ReviewRecord[]) {
  fakeApi();
  render(
    <NextIntlClientProvider locale="en" messages={{ brief, blast, prReview }}>
      <Providers>
        <OverviewTab headSha="aaa111" prId="p1" prBody="The description" reviews={reviews} onOpenTarget={vi.fn()} openProblem={null} />
      </Providers>
    </NextIntlClientProvider>,
  );
  await screen.findByText("Adds a limiter to the public API.");
}

const finding = (severity: "CRITICAL" | "WARNING", dismissed_at: string | null = null) =>
  ({ id: `${severity}${dismissed_at}`, severity, dismissed_at }) as ReviewRecord["findings"][number];

describe("OverviewTab", () => {
  it("orders banner, Intent with Risk areas beside Blast Radius, Review focus and description", async () => {
    await renderTab([]);
    const parts = [
      screen.getByRole("region", { name: "PR Brief" }),
      await screen.findByTestId("intent-card"),
      screen.getByRole("region", { name: "Risk areas" }),
      screen.getByRole("region", { name: "Blast radius" }),
      screen.getByRole("region", { name: "Review focus" }),
      screen.getByText("The description"),
    ];
    for (let i = 1; i < parts.length; i++) {
      expect(parts[i - 1]!.compareDocumentPosition(parts[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Intent and Risk areas share one column, Blast Radius is in the other.
    const column = parts[2]!.parentElement!;
    expect(column).toContainElement(parts[1]!);
    expect(column).not.toContainElement(parts[3]!);
    expect(column.parentElement).toContainElement(parts[3]!);
    expect(column.parentElement!.style.display).toBe("grid");
  });

  it("shows the newest completed review, labelled, without its summary", async () => {
    await renderTab([
      makeReview({ id: "old", agent_name: "Old Reviewer", score: 90, created_at: "2026-11-01T00:00:00Z" }),
      makeReview({
        findings: [finding("CRITICAL"), finding("CRITICAL", "2026-12-01"), finding("WARNING")],
      }),
      makeReview({ id: "sum", kind: "summary", score: 7, created_at: "2026-12-30T00:00:00Z" }),
      makeReview({ id: "none", verdict: null, score: 8, created_at: "2026-12-30T00:00:00Z" }),
    ]);
    const banner = screen.getByRole("region", { name: "PR Brief" });
    expect(banner).toHaveTextContent("From the latest review");
    expect(banner).toHaveTextContent("Request changes");
    expect(banner).toHaveTextContent("3 findings · 1 blockers");
    expect(banner).toHaveTextContent("Security Reviewer");
    expect(banner).toHaveTextContent("42");
    expect(banner).not.toHaveTextContent("Old Reviewer");
    expect(banner).not.toHaveTextContent("A review summary");
  });

  it("says there are no blockers", async () => {
    await renderTab([makeReview({ findings: [finding("WARNING")] })]);
    expect(screen.getByRole("region", { name: "PR Brief" })).toHaveTextContent("No blockers");
  });

  it("shows no verdict and no score without a completed review", async () => {
    await renderTab([makeReview({ verdict: null })]);
    const banner = screen.getByRole("region", { name: "PR Brief" });
    expect(banner).not.toHaveTextContent("From the latest review");
    expect(banner).not.toHaveTextContent("PR score");
  });
});
