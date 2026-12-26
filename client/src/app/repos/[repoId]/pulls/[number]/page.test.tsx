/* The PR page driven whole: the brief's items, the address and the diff. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import brief from "../../../../../../messages/en/brief.json";
import blast from "../../../../../../messages/en/blast.json";
import prReview from "../../../../../../messages/en/prReview.json";
import shell from "../../../../../../messages/en/shell.json";
import runsMessages from "../../../../../../messages/en/runs.json";
import { Providers } from "@/lib/providers";
import { addedPatch, apiError, fakeApi, gate, makeBrief, makePr, makeView } from "./_components/PrBrief/test-fixtures";

const BASE = "/repos/r1/pulls/482";

/** A browser history that the mocked router writes and the page reads. */
const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { entries: [""], index: 0 };
  const emit = () => listeners.forEach((l) => l());
  return {
    state,
    listeners,
    push: vi.fn((...[url]: [string, unknown?]) => {
      state.entries.splice(state.index + 1, Infinity, url);
      state.index += 1;
      emit();
    }),
    replace: vi.fn((url: string) => {
      state.entries[state.index] = url;
      emit();
    }),
    back: () => {
      state.index -= 1;
      emit();
    },
    url: () => state.entries[state.index]!,
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (l: () => void) => {
    nav.listeners.add(l);
    return () => void nav.listeners.delete(l);
  };
  return {
    usePathname: () => "/repos/r1/pulls/482",
    useParams: () => ({ repoId: "r1", number: "482" }),
    useRouter: () => ({ push: nav.push, replace: nav.replace }),
    useSearchParams: () => {
      const url = useSyncExternalStore(subscribe, nav.url);
      return new URLSearchParams(url.split("?")[1] ?? "");
    },
  };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import Page from "./page";

/** The elements that were scrolled into view. */
let scrolled: { element: Element; block: unknown }[] = [];

beforeEach(() => {
  scrolled = [];
  nav.state.entries = [BASE];
  nav.state.index = 0;
  nav.push.mockClear();
  nav.replace.mockClear();
  Element.prototype.scrollIntoView = function (options?: boolean | ScrollIntoViewOptions) {
    scrolled.push({ element: this, block: (options as ScrollIntoViewOptions | undefined)?.block });
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = (query = "") => {
  if (query) nav.state.entries = [`${BASE}?${query}`];
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief, blast, prReview, shell, runs: runsMessages }}>
      <Providers>
        <Page />
      </Providers>
    </NextIntlClientProvider>,
  );
};

const FOCUS = "Open src/big.ts at line 120";
const RISK = "Open src/config.ts";
const BRIEF = "GET /pulls/p1/brief";
const DETAIL = "GET /pulls/p1";
const POST = "POST /pulls/p1/brief";
const OLDER = "This link was made for an older commit, so the line may have moved.";
const GONE = "The linked line is no longer in this diff, so the top of the file is shown.";

const targetRow = () => document.querySelector<HTMLElement>("[data-target-row]");
const targetCard = () => document.querySelector<HTMLElement>("[data-target-file]");
const find = (name: string) => screen.findByRole("button", { name }, { timeout: 3000 });
const settled = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

/** The same PR after a push: one more line on top, so line 120 is another row. */
const pushedPr = () =>
  makePr({
    head_sha: "bbb222",
    body: "The new description",
    files: [
      { path: "src/big.ts", additions: 251, deletions: 0, patch: addedPatch(251).replaceAll("+row ", "+new row ") },
    ],
    files_count: 1,
  });

describe("PR page: opening a file from the brief", () => {
  it("pushes one address and shows the collapsed file open, outlined, with its line in the middle", async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    open();
    (await find(FOCUS)).focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(targetRow()).toHaveTextContent("row 120"), { timeout: 5000 });
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith(`${BASE}?tab=diff&file=src%2Fbig.ts&line=120&commit=aaa111`, { scroll: false });
    expect(targetRow()).toHaveAttribute("aria-current", "location");
    expect(targetCard()).toHaveTextContent("src/big.ts");
    expect(scrolled).toEqual([{ element: targetRow(), block: "center" }]);
    expect(screen.queryByText(OLDER)).not.toBeInTheDocument();
    // The snapshot was the loaded one, so the detail was not asked for again.
    expect(api.count(DETAIL)).toBe(1);
    expect(api.count(BRIEF)).toBe(2);
    // The commit is compared only: no request carries it.
    expect(api.urls.join(" ")).not.toMatch(/aaa111|commit/);
    expect(api.count(POST)).toBe(0);

    // Back returns to Overview; the same item scrolls again.
    act(() => nav.back());
    expect(nav.url()).toBe(BASE);
    await user.click(await find(FOCUS));
    await waitFor(() => expect(scrolled).toHaveLength(2), { timeout: 5000 });
    expect(scrolled[1]).toEqual({ element: targetRow(), block: "center" });
    // Renders the 250-line diff twice: about 1 s alone, over 5 s beside a heavy suite.
  }, 30_000);

  it("opens a risk's file at its top, without line or commit", async () => {
    fakeApi();
    const user = userEvent.setup();
    open();
    await user.click(await find(RISK));
    await waitFor(() => expect(targetCard()).toHaveTextContent("src/config.ts"));
    expect(nav.url()).toBe(`${BASE}?tab=diff&file=src%2Fconfig.ts`);
    expect(targetRow()).toBeNull();
    expect(targetCard()).toHaveTextContent("row 1");
    expect(scrolled).toEqual([{ element: targetCard()!.firstElementChild, block: "center" }]);
  });

  it("stays on Overview for a risk's file that is not in the diff", async () => {
    fakeApi();
    const user = userEvent.setup();
    open();
    await user.click(await find("Open src/gone.ts"));
    const risks = screen.getByRole("region", { name: "Risk areas" });
    expect(await within(risks).findByRole("alert")).toHaveTextContent("File not in this PR's diff");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("removes the target from the address on a manual tab change", async () => {
    fakeApi();
    const user = userEvent.setup();
    open("tab=diff&file=src%2Fbig.ts&line=120&commit=aaa111");
    await user.click(await screen.findByRole("button", { name: /Agent runs/ }));
    expect(nav.url()).toBe(`${BASE}?tab=findings`);
  });

  it.each([
    ["the brief's commit", "&commit=aaa111", false],
    ["no commit", "", false],
    ["another commit", "&commit=0ld", true],
    ["a malformed commit", "&commit=%3Cb%3Eevil%3C%2Fb%3E", true],
    ["an empty commit", "&commit=", true],
  ])("opens a shared link with %s", async (_name, commit, notice) => {
    const api = fakeApi();
    open(`tab=diff&file=src%2Fbig.ts&line=120${commit}`);
    await waitFor(() => expect(targetRow()).toHaveTextContent("row 120"), { timeout: 3000 });
    expect(screen.queryByText(OLDER) !== null).toBe(notice);
    expect(document.body).not.toHaveTextContent(/evil|0ld/);
    expect(api.urls.join(" ")).not.toMatch(/evil|0ld|commit/);
  });

  it.each(["9999", "0", "-3", "12abc"])("opens the top of the file for line=%s", async (line) => {
    fakeApi();
    open(`tab=diff&file=src%2Fbig.ts&line=${line}&commit=0ld`);
    expect(await screen.findByText(GONE, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(targetRow()).toBeNull();
    expect(screen.queryByText(OLDER)).not.toBeInTheDocument();
  });

  it("opens the same snapshot at once while a generation is still running", async () => {
    const running = gate();
    const api = fakeApi({
      [POST]: async () => {
        await running.wait;
        return makeView();
      },
    });
    const user = userEvent.setup();
    open();
    await user.click(await find("Regenerate"));
    await find("Generating…");
    await user.click(await find(FOCUS));
    await waitFor(() => expect(targetRow()).toHaveTextContent("row 120"));
    expect(api.count(DETAIL)).toBe(1);
    // The block was left and opened again: the generation still shows as running.
    act(() => nav.back());
    expect(await find("Generating…")).toBeDisabled();
    expect(screen.getByText("Adds a limiter to the public API.")).toBeInTheDocument();
    await act(async () => running.release());
    expect(await find("Regenerate")).toBeEnabled();
    expect(api.count(POST)).toBe(1);
  });

  it("does not open the older diff when the server has a newer snapshot; it opens after the reload", async () => {
    const reload = gate();
    let loads = 0;
    const api = fakeApi({
      [DETAIL]: async () => {
        if (loads++ === 0) return makePr();
        await reload.wait;
        return pushedPr();
      },
    });
    const user = userEvent.setup();
    open();
    const focus = await find(FOCUS);
    api.routes[BRIEF] = () => makeView({ snapshot_sha: "bbb222" });
    await user.click(focus);
    await settled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(await screen.findByText("Loading the updated files…")).toBeInTheDocument();

    await act(async () => reload.release());
    await waitFor(() => expect(targetRow()).toHaveTextContent("new row 120"));
    // Same number, another commit: opened, with the warning.
    expect(screen.getByText(OLDER)).toBeInTheDocument();
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it("reloads the detail when the brief view cannot be read, then opens", async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    open();
    const focus = await find(FOCUS);
    api.routes[BRIEF] = () => apiError(500, "internal_error");
    await user.click(focus);
    await waitFor(() => expect(targetRow()).toHaveTextContent("row 120"), { timeout: 3000 });
    expect(api.count(DETAIL)).toBe(2);
  });

  it("opens nothing and says so when the updated files cannot be loaded", async () => {
    let loads = 0;
    const api = fakeApi({ [DETAIL]: () => (loads++ === 0 ? makePr() : apiError(500, "internal_error")) });
    const user = userEvent.setup();
    open();
    const focus = await find(FOCUS);
    api.routes[BRIEF] = () => makeView({ snapshot_sha: "bbb222" });
    await user.click(focus);

    const section = screen.getByRole("region", { name: "Review focus" });
    expect(await within(section).findByRole("alert", {}, { timeout: 4000 })).toHaveTextContent(
      "Couldn’t load the updated files, so the diff was not opened.",
    );
    expect(nav.push).not.toHaveBeenCalled();
    // The loaded page stays.
    expect(screen.getByText("The description of the PR")).toBeInTheDocument();
  });

  it("opens nothing while offline: a paused reload has not loaded the newer files", async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    open();
    const focus = await find(FOCUS);
    api.routes[BRIEF] = () => makeView({ snapshot_sha: "bbb222" });
    api.routes[DETAIL] = pushedPr;
    onlineManager.setOnline(false);
    try {
      await user.click(focus);
      const section = screen.getByRole("region", { name: "Review focus" });
      expect(await within(section).findByRole("alert")).toHaveTextContent(
        "Couldn’t load the updated files, so the diff was not opened.",
      );
      expect(nav.push).not.toHaveBeenCalled();
      expect(api.count(DETAIL)).toBe(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("keeps only the latest pending target", async () => {
    const read = gate();
    const api = fakeApi();
    const user = userEvent.setup();
    open();
    const focus = await find(FOCUS);
    api.routes[BRIEF] = async () => {
      await read.wait;
      return makeView();
    };
    await user.click(focus);
    await user.click(screen.getByRole("button", { name: RISK }));
    await act(async () => read.release());
    await waitFor(() => expect(targetCard()).toHaveTextContent("src/config.ts"));
    await settled();
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a manual tab change", async () => userEvent.click(screen.getByRole("button", { name: /Files changed/ }))],
    ["Back", async () => act(() => nav.back())],
    ["leaving the page", async () => cleanup()],
  ])("drops a pending target on %s", async (_name, leave) => {
    const read = gate();
    const api = fakeApi();
    nav.state.entries = [`${BASE}?tab=findings`, BASE];
    nav.state.index = 1;
    open();
    const user = userEvent.setup();
    const focus = await find(FOCUS);
    api.routes[BRIEF] = async () => {
      await read.wait;
      return makeView();
    };
    await user.click(focus);
    await leave();
    await act(async () => read.release());
    await settled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it.each([
    ["success", () => makeView({ snapshot_refreshed: true, snapshot_sha: "bbb222" })],
    ["failure", () => apiError(502, "provider_error", { snapshot_refreshed: true })],
  ])("shows the refreshed files and description after a generation, %s included", async (_name, outcome) => {
    let loads = 0;
    const api = fakeApi({ [DETAIL]: () => (loads++ === 0 ? makePr() : pushedPr()), [POST]: outcome });
    const user = userEvent.setup();
    open();
    await user.click(await find("Regenerate"));
    expect(await screen.findByText("The new description")).toBeInTheDocument();
    expect(screen.queryByText("The description of the PR")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Files changed/ }));
    await user.click(await screen.findByText("src/big.ts"));
    expect(await screen.findByText("new row 1")).toBeInTheDocument();
    expect(api.count(DETAIL)).toBe(2);
    expect(api.count(POST)).toBe(1);
  });

  it("makes a target wait for the reload that follows a generation", async () => {
    const reload = gate();
    let loads = 0;
    const api = fakeApi({
      [DETAIL]: async () => {
        if (loads++ === 0) return makePr();
        await reload.wait;
        // Stored before the snapshot was tracked: new files under the same SHA.
        return { ...pushedPr(), head_sha: "aaa111" };
      },
      [POST]: () => makeView({ snapshot_refreshed: true }),
    });
    const user = userEvent.setup();
    open();
    await user.click(await find("Regenerate"));
    await screen.findByText("Loading the updated files…");
    await user.click(await find(FOCUS));
    await settled();
    expect(nav.push).not.toHaveBeenCalled();
    await act(async () => reload.release());
    await waitFor(() => expect(targetRow()).toHaveTextContent("new row 120"));
    expect(api.count(DETAIL)).toBe(2);
  });

  it("opens only the newest files when a generation replaces the snapshot during a click's own reload", async () => {
    const running = gate();
    const clickReload = gate();
    const generationReload = gate();
    let loads = 0;
    const filesOf = (sha: string, word: string) =>
      makePr({
        head_sha: sha,
        body: `${word} description`,
        files: [{ path: "src/big.ts", additions: 251, deletions: 0, patch: addedPatch(251).replaceAll("+row ", `+${word} row `) }],
        files_count: 1,
      });
    const api = fakeApi({
      [DETAIL]: async () => {
        const load = loads++;
        if (load === 0) return makePr();
        if (load === 1) {
          await clickReload.wait;
          return filesOf("bbb222", "middle");
        }
        await generationReload.wait;
        return filesOf("ccc333", "newest");
      },
      [POST]: async () => {
        await running.wait;
        return makeView({ snapshot_refreshed: true, snapshot_sha: "ccc333" });
      },
    });
    const user = userEvent.setup();
    open();
    await user.click(await find("Regenerate"));
    await find("Generating…");

    // The click finds a newer snapshot on the server and starts reloading it.
    api.routes[BRIEF] = () => makeView({ snapshot_sha: "bbb222" });
    await user.click(await find(FOCUS));
    await waitFor(() => expect(api.count(DETAIL)).toBe(2));
    // The generation ends meanwhile and starts its own reload.
    await act(async () => running.release());
    await waitFor(() => expect(api.count(DETAIL)).toBe(3));

    // The first reload answers late: nothing may open from it.
    await act(async () => clickReload.release());
    await settled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await act(async () => generationReload.release());
    await waitFor(() => expect(targetRow()).toHaveTextContent("newest row 120"));
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it("still does not open the older diff after the reload that follows a generation failed", async () => {
    let loads = 0;
    const api = fakeApi({
      // The first reload fails through its one retry; a later one succeeds.
      [DETAIL]: () => {
        const load = loads++;
        if (load === 0) return makePr();
        if (load <= 2) return apiError(500, "internal_error");
        return { ...pushedPr(), head_sha: "aaa111" };
      },
      // New files under the same SHA: the SHAs alone cannot tell them apart.
      [POST]: () => makeView({ snapshot_refreshed: true }),
    });
    const user = userEvent.setup();
    open();
    await user.click(await find("Regenerate"));
    await waitFor(() => expect(api.count(DETAIL)).toBe(3), { timeout: 4000 });
    await settled();

    await user.click(await find(FOCUS));
    await waitFor(() => expect(targetRow()).toHaveTextContent("new row 120"), { timeout: 4000 });
    expect(api.count(DETAIL)).toBe(4);
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it("never generates by itself: not on load, not on a stale brief, not while opening items", async () => {
    const api = fakeApi({
      [BRIEF]: () => makeView({ stale: true, stale_reasons: ["head_changed"], brief: makeBrief() }),
    });
    const user = userEvent.setup();
    open();
    await user.click(await find(FOCUS));
    await waitFor(() => expect(targetRow()).not.toBeNull());
    act(() => nav.back());
    await find("Regenerate");
    await settled();
    expect(api.calls.filter((c) => !c.startsWith("GET "))).toEqual([]);
  });
});
