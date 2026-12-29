import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import shell from "../../../../messages/en/shell.json";
import type { PrFile } from "@devdigest/shared";
import { FileCard, type ViewerTarget } from "./FileCard";

const scroll = vi.fn();
beforeEach(() => {
  scroll.mockReset();
  Element.prototype.scrollIntoView = scroll;
});
afterEach(cleanup);

const bigFile = (): PrFile => ({
  path: "src/big.ts",
  additions: 250,
  deletions: 0,
  patch: ["@@ -0,0 +1,250 @@", ...Array.from({ length: 250 }, (_, i) => `+row ${i + 1}`)].join("\n"),
});
const target = (line: number | null, key = "k1"): ViewerTarget => ({ path: "src/big.ts", line, older: false, key });

const card = (file: PrFile, to?: ViewerTarget) => (
  <NextIntlClientProvider locale="en" messages={{ shell }}>
    <FileCard file={file} target={to} />
  </NextIntlClientProvider>
);
const row = () => document.querySelector<HTMLElement>("[data-target-row]");

describe("FileCard target", () => {
  it("keeps a large file collapsed without a target", () => {
    render(card(bigFile()));
    expect(screen.queryByText("row 120")).not.toBeInTheDocument();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("opens a large file, outlines it, highlights the row and scrolls it to the middle", () => {
    render(card(bigFile(), target(120)));
    expect(row()).toHaveTextContent("row 120");
    expect(row()).toHaveAttribute("aria-current", "location");
    expect(row()!.style.outline).toContain("solid");
    expect(document.querySelector<HTMLElement>("[data-target-file]")!.style.boxShadow).not.toBe("");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(row());
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
  });

  it("targets the added row where a deleted row shows the same number", () => {
    const file: PrFile = { path: "src/big.ts", additions: 1, deletions: 1, patch: "@@ -5,1 +5,1 @@\n-old five\n+new five" };
    render(card(file, target(5)));
    expect(row()).toHaveTextContent("new five");
    expect(row()).not.toHaveTextContent("old five");
  });

  it("does not scroll again when the file is fetched again, only on a new address", async () => {
    const { rerender } = render(card(bigFile(), target(120)));
    rerender(card(bigFile(), target(120)));
    expect(scroll).toHaveBeenCalledTimes(1);
    // The reader may collapse the opened card; a refetch does not reopen it.
    await userEvent.setup().click(screen.getByText("src/big.ts"));
    rerender(card(bigFile(), target(120)));
    expect(screen.queryByText("row 120")).not.toBeInTheDocument();
    rerender(card(bigFile(), target(7, "k2")));
    expect(row()).toHaveTextContent("row 7");
    expect(scroll).toHaveBeenCalledTimes(2);
  });
});
