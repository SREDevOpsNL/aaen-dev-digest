import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import shell from "../../../../../../../../messages/en/shell.json";
import { Providers } from "@/lib/providers";
import type { DiffTarget } from "@/lib/diff-target";
import { DiffTab } from "./DiffTab";
import { addedPatch, fakeApi } from "../PrBrief/test-fixtures";

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/pulls/482" }));

const scroll = vi.fn();
beforeEach(() => {
  scroll.mockReset();
  Element.prototype.scrollIntoView = scroll;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const files = [{ path: "src/a.ts", additions: 3, deletions: 0, patch: addedPatch(3) }];
function renderTab(target: DiffTarget) {
  const api = fakeApi();
  const view = render(
    <NextIntlClientProvider locale="en" messages={{ shell }}>
      <Providers>
        <DiffTab prId="p1" filesCount={1} files={files} target={target} headSha="aaa111" />
      </Providers>
    </NextIntlClientProvider>,
  );
  return { api, view };
}

const MISSING = "File not in this PR's diff";
const GONE = "The linked line is no longer in this diff, so the top of the file is shown.";
const OLDER = "This link was made for an older commit, so the line may have moved.";

describe("DiffTab notices", () => {
  it("says at the top that the file is not in the diff, and scrolls to the notice", () => {
    renderTab({ file: "src/nope.ts", line: 2, commit: "0ld" });
    const notice = screen.getByText(MISSING);
    expect(notice.compareDocumentPosition(screen.getByText("src/a.ts"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(scroll.mock.contexts).toEqual([notice]);
    expect(screen.queryByText(GONE)).not.toBeInTheDocument();
  });

  it("opens the top of the file when the line is no longer in the diff", () => {
    renderTab({ file: "src/a.ts", line: 40, commit: "0ld" });
    expect(screen.getByText(GONE)).toBeInTheDocument();
    expect(document.querySelector("[data-target-row]")).toBeNull();
    expect(screen.queryByText(OLDER)).not.toBeInTheDocument();
  });

  it("warns beside the row for another commit, without showing the commit", () => {
    const { api, view } = renderTab({ file: "src/a.ts", line: 2, commit: "<script>x</script>" });
    expect(screen.getByText(OLDER).nextElementSibling).toContainElement(
      document.querySelector<HTMLElement>("[data-target-row]"),
    );
    expect(view.container).not.toHaveTextContent("script");
    expect(api.urls.join(" ")).not.toContain("script");
  });

  it("gives no notice for the shown commit", () => {
    renderTab({ file: "src/a.ts", line: 2, commit: "aaa111" });
    for (const text of [MISSING, GONE, OLDER]) expect(screen.queryByText(text)).not.toBeInTheDocument();
  });
});
