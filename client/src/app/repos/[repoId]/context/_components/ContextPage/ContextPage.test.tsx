import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ContextListing } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/context.json";
import { ToastProvider } from "@/lib/toast";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "r1" }),
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: "r1", full_name: "acme/app" }] }),
  useRepoNotFound: () => false,
}));

import { ContextPage } from "./ContextPage";

const SHA = "0123456789abcdef";
const doc = (path: string, tokens: number, agents: string[] = [], skills: string[] = []) => ({
  path,
  tokens,
  github_url: `https://github.com/acme/app/blob/${SHA}/${path}`,
  used_by: {
    agents: agents.map((name) => ({ id: name, name })),
    skills: skills.map((name) => ({ id: name, name })),
  },
});
const ready: ContextListing = {
  repo_id: "r1",
  state: "ready",
  commit_sha: SHA,
  last_synced_at: null,
  docs: [doc("specs/b.md", 10), doc("specs/a.md", 1240, ["Security", "Perf"], ["Rules"]), doc("docs/z.md", 5)],
  not_attachable: [
    { path: "docs/huge.md", reason: "too_large", size_bytes: 300000 },
    { path: "docs/latin1.md", reason: "not_text", size_bytes: 40 },
  ],
  not_listed_count: 3,
  totals: { files: 3, tokens: 1255 },
};

let listing: ContextListing | null = ready;
const requests: { method: string; path: string; body?: string }[] = [];

beforeEach(() => {
  listing = ready;
  requests.length = 0;
  nav.search = "";
  nav.replace.mockReset();
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    requests.push({ method, path: url.pathname + url.search, body: init?.body as string | undefined });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (url.pathname === "/repos/r1/context") {
      return listing ? json(listing) : json({ error: { code: "x", message: "boom" } }, 500);
    }
    if (url.pathname === "/repos/r1/context/file") {
      const path = url.searchParams.get("path")!;
      return json({ path, commit_sha: SHA, body: `# Body of ${path}`, tokens: 1, github_url: "https://github.com/acme/app/blob/x/y" });
    }
    if (url.pathname === "/agents") return json([{ id: "ag1", name: "Security", enabled: true }]);
    if (url.pathname === "/skills") return json([{ id: "sk1", name: "Rules", enabled: false }]);
    if (url.pathname === "/agents/ag1/context" || url.pathname === "/skills/sk1/context") {
      return json({ entries: [], inherited: [], repos: [], budget: { total_tokens: 8000, per_document_tokens: 4000 } });
    }
    return json({});
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ context: messages }}>
        <ToastProvider>
          <ContextPage />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const listed = () => requests.filter((r) => r.path === "/repos/r1/context");

describe("Project Context page", () => {
  it("groups by folder, previews the first document and filters by path", async () => {
    const user = userEvent.setup();
    renderPage();
    const specs = await screen.findByRole("list", { name: "specs" });
    expect(within(specs).getAllByRole("listitem").map((li) => within(li).getAllByRole("button")[0]!.textContent)).toEqual(["a.md", "b.md"]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["docs", "specs", "Not attachable"]);
    expect(await screen.findByRole("heading", { name: "Body of docs/z.md" })).toBeInTheDocument();
    expect(screen.getByText("1,240 tokens")).toBeInTheDocument();

    await user.click(within(specs).getByRole("button", { name: "a.md" }));
    expect(nav.replace).toHaveBeenCalledWith("/repos/r1/context?path=specs%2Fa.md", { scroll: false });

    await user.type(screen.getByRole("textbox", { name: "Filter by path…" }), "specs/b");
    expect(screen.getByRole("button", { name: "b.md" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "z.md" })).not.toBeInTheDocument();
  });

  it("opens the document named by ?path=", async () => {
    nav.search = "path=specs%2Fb.md";
    renderPage();
    expect(await screen.findByRole("heading", { name: "Body of specs/b.md" })).toBeInTheDocument();
  });

  it("lists not-attachable files with their reason and no attach control, and summarises in the footer", async () => {
    renderPage();
    const group = await screen.findByRole("list", { name: "Not attachable" });
    expect(group).toHaveTextContent("docs/huge.md");
    const [huge, binary] = within(group).getAllByRole("listitem");
    expect(huge).toHaveTextContent("docs/huge.md");
    expect(huge).toHaveTextContent("over 256 KB");
    expect(binary).toHaveTextContent("docs/latin1.md");
    expect(binary).toHaveTextContent("not UTF-8 text");
    expect(screen.queryByRole("button", { name: /Attach docs\/(huge|latin1)\.md/ })).not.toBeInTheDocument();
    expect(within(group).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("3 files · 1,255 tokens · at 0123456")).toBeInTheDocument();
    expect(screen.getByText("Last sync: none")).toBeInTheDocument();
    expect(screen.getByText("3 more not listed")).toBeInTheDocument();
  });

  it("shows the last sync time and lists again on Refresh", async () => {
    listing = { ...ready, last_synced_at: "2026-12-24T10:30:00.000Z" };
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText(/Last sync: Dec 24, 2026, 10:30/)).toBeInTheDocument();
    const previews = () => requests.filter((r) => r.path.startsWith("/repos/r1/context/file"));
    await waitFor(() => expect(previews()).toHaveLength(1));
    listing = { ...listing, commit_sha: "fedcba9876543210" };
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(listed()).toHaveLength(2));
    // The new HEAD reaches the footer and the preview is read again.
    expect(await screen.findByText(/at fedcba9$/)).toBeInTheDocument();
    await waitFor(() => expect(previews()).toHaveLength(2));
    expect(requests.every((r) => r.method === "GET")).toBe(true);
  });

  it("lists agents and skills that use a document, from the keyboard", async () => {
    const user = userEvent.setup();
    renderPage();
    const trigger = await screen.findByRole("button", { name: "Used by 2 agents" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("list", { name: "Agents" })).toHaveTextContent("SecurityPerf");
    expect(screen.getByRole("list", { name: "Skills" })).toHaveTextContent("Rules");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("attaches a document to an agent and shows the provider notice", async () => {
    const user = userEvent.setup();
    renderPage();
    const trigger = await screen.findByRole("button", { name: "Attach specs/a.md to…" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText(messages.providerNotice)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Rules (disabled)" })).toBeInTheDocument();
    screen.getByRole("button", { name: "Security" }).focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Attached specs/a.md to Security")).toBeInTheDocument();
    expect(requests.find((r) => r.method === "PUT")).toEqual({
      method: "PUT",
      path: "/agents/ag1/context",
      body: JSON.stringify({ docs: [{ repo_id: "r1", path: "specs/a.md" }] }),
    });
  });

  it("attaches a document to a skill, with the notice naming the provider and the trace", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Attach docs/z.md to…" }));
    expect(
      screen.getByText("Attached documents are sent to the model provider on every run and are stored in the run trace. They are also sent to the model that writes PR briefs."),
    ).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Rules (disabled)" }));
    expect(await screen.findByText("Attached docs/z.md to Rules")).toBeInTheDocument();
    expect(requests.find((r) => r.method === "PUT")).toEqual({
      method: "PUT",
      path: "/skills/sk1/context",
      body: JSON.stringify({ docs: [{ repo_id: "r1", path: "docs/z.md" }] }),
    });
  });

  it("shows no 'not listed' line when every document is listed", async () => {
    listing = { ...ready, not_listed_count: 0 };
    renderPage();
    expect(await screen.findByText("3 files · 1,255 tokens · at 0123456")).toBeInTheDocument();
    expect(screen.queryByText(/not listed/)).not.toBeInTheDocument();
  });

  it("shows the cloning state without a list", async () => {
    listing = { ...ready, state: "cloning", docs: [] };
    renderPage();
    expect(await screen.findByText("Repository is still cloning")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("re-clones an unavailable clone through the repository refresh, not a resync", async () => {
    listing = { ...ready, state: "unavailable", docs: [] };
    const user = userEvent.setup();
    renderPage();
    const reclone = await screen.findByRole("button", { name: "Re-clone repo" });
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    await user.click(reclone);
    expect(screen.getByText("Clone unavailable")).toBeInTheDocument();
    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    expect(requests.filter((r) => r.method === "POST").map((r) => r.path)).toEqual(["/repos/r1/refresh"]);
  });

  it("shows the empty state with a GitHub link and no create or upload action", async () => {
    listing = { ...ready, docs: [], not_attachable: [], not_listed_count: 0, totals: { files: 0, tokens: 0 } };
    renderPage();
    expect(await screen.findByText("No spec files yet. Drop your PRDs, tech specs, and acceptance criteria here.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the repository on GitHub" })).toHaveAttribute("href", "https://github.com/acme/app");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Refresh"]);
    // Nor a create link or an upload control: the GitHub link is the only one.
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(document.querySelector("input, textarea")).toBeNull();
  });

  it("shows an error with Retry", async () => {
    listing = null;
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("Couldn’t load the project context")).toBeInTheDocument();
    listing = ready;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "specs" })).toBeInTheDocument();
  });
});
