import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared";
import blast from "../../../../../../../../messages/en/blast.json";
import { Providers } from "@/lib/providers";
import { BlastRadiusCard } from "./BlastRadiusCard";
import { fakeApi, makeBlast } from "../PrBrief/test-fixtures";

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/pulls/482" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderCard(data: BlastRadiusResponse) {
  fakeApi({ "GET /pulls/p1/blast-radius": () => data });
  render(
    <NextIntlClientProvider locale="en" messages={{ blast }}>
      <Providers>
        <BlastRadiusCard prId="p1" headSha="aaa111" />
      </Providers>
    </NextIntlClientProvider>,
  );
}

const counts = () =>
  screen.getAllByRole("definition").map((d, i) => `${d.textContent} ${screen.getAllByRole("term")[i]!.textContent}`);

describe("BlastRadiusCard", () => {
  it("asks again when a detail refresh brings another commit", async () => {
    let refreshed = false;
    fakeApi({
      "GET /pulls/p1/blast-radius": () =>
        refreshed
          ? makeBlast()
          : makeBlast({ degraded: true, reason: "stale_pr_files", index: null, pr_files_incomplete: true }),
    });
    const card = (headSha: string) => (
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <Providers>
          <BlastRadiusCard prId="p1" headSha={headSha} />
        </Providers>
      </NextIntlClientProvider>
    );
    const { rerender } = render(card("aaa111"));
    expect(await screen.findByText(/not from the PR's current commit/)).toBeInTheDocument();

    refreshed = true;
    rerender(card("bbb222"));
    expect(await screen.findByRole("button", { name: "Show changed symbols" })).toBeInTheDocument();
    expect(screen.queryByText(/not from the PR's current commit/)).not.toBeInTheDocument();
  });

  it("counts symbols, callers, endpoints and distinct cron jobs, and expands to callers as text", async () => {
    renderCard(makeBlast());
    await screen.findByRole("button", { name: "Show changed symbols" });
    expect(counts()).toEqual(["2 symbols", "3 callers", "1 endpoints", "2 cron/jobs"]);
    expect(screen.queryByText("webhooks — src/api.ts:7")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Show changed symbols" }));
    expect(screen.getByRole("button", { name: "Hide changed symbols" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("webhooks — src/api.ts:7").closest("a, button")).toBeNull();
    expect(screen.getByText("2 more not listed")).toBeInTheDocument();
    expect(screen.getByText("No callers found in the index.")).toBeInTheDocument();
  });

  it.each([
    ["flag_off", "indexing is turned off"],
    ["no_data", "the repository is not indexed"],
    ["index_failed", "the last index run did not complete"],
    ["no_pr_files", "the PR's files are not loaded"],
    ["stale_pr_files", "the stored files are not from the PR's current commit"],
  ] as const)("says why the data is missing (%s) and shows no zero counts", async (reason, text) => {
    renderCard(
      makeBlast({
        degraded: true,
        reason,
        changed_symbols: [],
        downstream: [],
        totals: { symbols: 0, callers: 0, test_callers: 0, caller_files: 0, endpoints: 0 },
      }),
    );
    const card = await screen.findByRole("region", { name: "Blast radius" });
    expect(await within(card).findByText(`Blast radius is unavailable: ${text}.`)).toBeInTheDocument();
    expect(within(card).getByText("This does not mean the change has no impact.")).toBeInTheDocument();
    expect(within(card).queryByRole("definition")).not.toBeInTheDocument();
  });

  it("names every gap of incomplete data beside the counts", async () => {
    renderCard(
      makeBlast({
        degraded: true,
        reason: "index_partial",
        truncated: true,
        files_not_indexed: ["a.ts"],
        pr_files_incomplete: true,
      }),
    );
    expect(await screen.findByText("Partial data: the index is partial. Some impact may be missing.")).toBeInTheDocument();
    expect(screen.getByText("Some callers are not listed because of a limit.")).toBeInTheDocument();
    expect(screen.getByText("1 changed file is not indexed, so its impact is unknown.")).toBeInTheDocument();
    expect(screen.getByText("Only some of the PR's files are loaded, so impact may be missing.")).toBeInTheDocument();
    expect(screen.getAllByRole("definition")).toHaveLength(4);
  });
});
