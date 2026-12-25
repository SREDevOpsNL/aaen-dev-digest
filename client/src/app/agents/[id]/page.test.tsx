import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import agents from "../../../../messages/en/agents.json";
import context from "../../../../messages/en/context.json";
import { Providers } from "@/lib/providers";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/agents/ag1",
  useParams: () => ({ id: "ag1" }),
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import Page from "./page";

const agent = {
  id: "ag1", name: "Reviewer", description: "", provider: "openai", model: "m", system_prompt: "p",
  output_schema: null, strategy: "auto", ci_fail_on: "critical", repo_intel: true, enabled: true, version: 1,
};

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input).pathname;
    const body =
      path === "/agents/ag1" ? agent
      : path === "/agents/ag1/context" ? { entries: [], inherited: [], repos: [], budget: { total_tokens: 8000, per_document_tokens: 4000 } }
      : [];
    return new Response(JSON.stringify(body), { status: 200 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderPage = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ agents, context }}>
      <Providers>
        <Page />
      </Providers>
    </NextIntlClientProvider>,
  );

describe("agent page Context tab", () => {
  it("puts the chosen tab in the URL", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Context" }));
    expect(nav.replace).toHaveBeenCalledWith("/agents/ag1?tab=context");
  });

  it("opens the Context tab named by ?tab=context", async () => {
    nav.search = "tab=context";
    renderPage();
    expect(await screen.findByRole("heading", { name: "Project context" })).toBeInTheDocument();
  });
});
