import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ContextAttachments } from "@devdigest/shared";
import context from "../../../../messages/en/context.json";
import { Providers } from "@/lib/providers";

vi.mock("next/navigation", () => ({ usePathname: () => "/agents/ag1" }));

import { ContextTab } from "./ContextTab";

const SHA = "abcdef0123456789";
const budget = { total_tokens: 8000, per_document_tokens: 4000 };
const repos = [
  { repo_id: "r1", full_name: "acme/app", state: "ready" as const, commit_sha: SHA },
  { repo_id: "r2", full_name: "acme/lib", state: "ready" as const, commit_sha: SHA },
];
const entry = (path: string, tokens: number | null, position: number, present = true) => ({ repo_id: "r1", path, position, present, tokens });

let stored: ContextAttachments;
let failSave = false;
const puts: { path: string; docs: string[] }[] = [];
const sent: { repo_id: string; path: string }[][] = [];
const fileReads: string[] = [];

const listing = (repoId: string) => ({
  repo_id: repoId,
  state: "ready",
  commit_sha: SHA,
  last_synced_at: null,
  docs: (repoId === "r1" ? ["a.md", "b.md", "new.md"] : ["lib.md"]).map((path) => ({
    path,
    tokens: 100,
    github_url: "https://github.com/acme/app/blob/x/y",
    used_by: { agents: [], skills: [] },
  })),
  not_attachable: [],
  not_listed_count: 0,
  totals: { files: 3, tokens: 300 },
});

beforeEach(() => {
  failSave = false;
  puts.length = 0;
  sent.length = 0;
  fileReads.length = 0;
  stored = {
    entries: [entry("a.md", 5000, 0), entry("b.md", 2000, 1), entry("gone.md", null, 2, false)],
    inherited: [{ repo_id: "r1", path: "rules.md", skill_id: "sk1", skill_name: "Rules", present: true, tokens: 1500 }],
    repos,
    budget,
  };
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (/^\/(agents|skills)\/[^/]+\/context$/.test(url.pathname)) {
      if (init?.method !== "PUT") return json(url.pathname.startsWith("/skills") ? { ...stored, inherited: [] } : stored);
      const { docs } = JSON.parse(init.body as string) as { docs: { repo_id: string; path: string }[] };
      puts.push({ path: url.pathname, docs: docs.map((d) => d.path) });
      sent.push(docs);
      if (failSave) return json({ error: { code: "path_not_found", message: "Not a document at abcdef0: new.md" } }, 422);
      stored = {
        ...stored,
        entries: docs.map((d, position) => ({
          ...(stored.entries.find((e) => e.repo_id === d.repo_id && e.path === d.path) ?? entry(d.path, 100, position)),
          repo_id: d.repo_id,
        })),
      };
      return json(stored);
    }
    const repo = /^\/repos\/(r\d)\/context$/.exec(url.pathname)?.[1];
    if (repo) return json(listing(repo));
    if (url.pathname.endsWith("/context/file")) {
      fileReads.push(url.pathname + url.search);
      return json({ path: url.searchParams.get("path"), commit_sha: SHA, body: "# Previewed", tokens: 1, github_url: "https://github.com/acme/app/blob/x/y" });
    }
    return json([]);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWith(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context }}>
      <Providers>{ui}</Providers>
    </NextIntlClientProvider>,
  );
}
const renderTab = () => renderWith(<ContextTab kind="agent" ownerId="ag1" />);
const group = () => screen.findByRole("region", { name: "acme/app" });
const paths = (region: HTMLElement) =>
  within(region).getAllByRole("listitem").map((li) => li.querySelector(".mono")!.textContent);

describe("Context tab", () => {
  it("groups documents with tokens and a total that includes inherited ones, with warnings in text", async () => {
    renderTab();
    const region = await group();
    expect(paths(region)).toEqual(["a.md", "b.md", "gone.md", "rules.md"]);
    expect(within(region).getByText("5,000 tokens")).toBeInTheDocument();
    expect(within(region).getByText("Total: 8,500 tokens")).toBeInTheDocument();
    expect(within(region).getByText("Will be skipped: over the per-document budget of 4,000 tokens.")).toBeInTheDocument();
    expect(within(region).getByText(/Will be skipped: the total is over the budget of 8,000 tokens/)).toBeInTheDocument();
    expect(within(region).getByText("missing at abcdef0")).toBeInTheDocument();
    expect(within(region).getByText("from skill Rules (read only)")).toBeInTheDocument();
    expect(within(region).queryByRole("button", { name: "Remove rules.md" })).not.toBeInTheDocument();
    expect(
      screen.getByText("Attached documents are sent to the model provider on every run and are stored in the run trace. They are also sent to the model that writes PR briefs."),
    ).toBeInTheDocument();
    // Inherited rows are read only: previewable, but not movable.
    expect(within(region).queryByRole("button", { name: "Move rules.md up" })).not.toBeInTheDocument();
    expect(within(region).queryByRole("button", { name: "Move rules.md down" })).not.toBeInTheDocument();
  });

  it("keeps totals, warnings and reordering within each repository group", async () => {
    const lib = (path: string, tokens: number, position: number) => ({ ...entry(path, tokens, position), repo_id: "r2" });
    stored = {
      ...stored,
      // Interleaved; acme/app sits exactly on both budgets' totals, acme/lib one token over.
      entries: [entry("a.md", 4000, 0), lib("lib.md", 4001, 1), entry("b.md", 4000, 2), lib("two.md", 4000, 3)],
      // Also attached directly, so it counts once.
      inherited: [{ repo_id: "r2", path: "lib.md", skill_id: "sk1", skill_name: "Rules", present: true, tokens: 4001 }],
    };
    const user = userEvent.setup();
    renderTab();
    const app = await group();
    const other = screen.getByRole("region", { name: "acme/lib" });
    expect(within(app).getByText("Total: 8,000 tokens")).toBeInTheDocument();
    expect(within(app).queryByText(/Will be skipped/)).not.toBeInTheDocument();
    expect(within(other).getByText("Total: 8,001 tokens")).toBeInTheDocument();
    expect(within(other).getByText("Will be skipped: over the per-document budget of 4,000 tokens.")).toBeInTheDocument();
    expect(within(other).getByText(/the total is over the budget of 8,000 tokens/)).toBeInTheDocument();
    expect(paths(other)).toEqual(["lib.md", "two.md"]);

    within(app).getByRole("button", { name: "Move a.md down" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(puts.map((p) => p.docs)).toEqual([["b.md", "lib.md", "a.md", "two.md"]]));
    expect(paths(await group())).toEqual(["b.md", "a.md"]);
  });

  it("reorders, removes and adds from the keyboard, saving the whole list each time", async () => {
    const user = userEvent.setup();
    renderTab();
    await group();
    const press = async (name: string) => {
      const button = await screen.findByRole("button", { name });
      await waitFor(() => expect(button).toBeEnabled());
      button.focus();
      await user.keyboard("{Enter}");
    };
    await press("Move b.md up");
    await waitFor(() => expect(puts).toHaveLength(1));
    await press("Remove gone.md");
    await waitFor(() => expect(puts).toHaveLength(2));
    await press("Add new.md");
    await waitFor(() => expect(puts).toHaveLength(3));
    expect(puts.map((p) => p.docs)).toEqual([
      ["b.md", "a.md", "gone.md"],
      ["b.md", "a.md"],
      ["b.md", "a.md", "new.md"],
    ]);
    expect(paths(await group())).toEqual(["b.md", "a.md", "new.md", "rules.md"]);
  });

  it("browses the chosen repository and previews a document read-only", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.selectOptions(await screen.findByRole("combobox", { name: "Repository" }), "r2");
    await user.click(await screen.findByRole("button", { name: "Preview lib.md" }));
    expect(await screen.findByRole("heading", { name: "Previewed" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /edit/i })).not.toBeInTheDocument();

    // An attached document previews too, from its own repository.
    await user.click(within(await group()).getByRole("button", { name: "Preview a.md" }));
    await waitFor(() => expect(fileReads).toContain("/repos/r1/context/file?path=a.md"));

    await user.click(screen.getByRole("button", { name: "Add lib.md" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.at(-1)).toEqual({ repo_id: "r2", path: "lib.md" });
    expect(await screen.findByRole("region", { name: "acme/lib" })).toHaveTextContent("lib.md");
  });

  it("goes back to the stored list and shows the server's reason when a save fails", async () => {
    failSave = true;
    const user = userEvent.setup();
    renderTab();
    await user.click(await screen.findByRole("button", { name: "Add new.md" }));
    expect(await screen.findByText("Not a document at abcdef0: new.md")).toBeInTheDocument();
    await waitFor(async () => expect(paths(await group())).toEqual(["a.md", "b.md", "gone.md", "rules.md"]));
    expect(screen.getByRole("button", { name: "Add new.md" })).toBeEnabled();
  });

  it("saves a skill's list to the skill's endpoint", async () => {
    const user = userEvent.setup();
    renderWith(<ContextTab kind="skill" ownerId="sk1" />);
    await user.click(await screen.findByRole("button", { name: "Remove gone.md" }));
    await waitFor(() => expect(puts).toEqual([{ path: "/skills/sk1/context", docs: ["a.md", "b.md"] }]));
  });
});
