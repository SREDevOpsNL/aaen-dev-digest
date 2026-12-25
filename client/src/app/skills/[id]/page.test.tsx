import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import context from "../../../../messages/en/context.json";
import skills from "../../../../messages/en/skills.json";
import { Providers } from "@/lib/providers";

vi.mock("next/navigation", () => ({
  usePathname: () => "/skills/sk1",
  useParams: () => ({ id: "sk1" }),
  useSearchParams: () => new URLSearchParams("tab=context"),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import Page from "./page";

const skill = {
  id: "sk1", name: "Rules", description: "", type: "rubric", source: "manual",
  body: "body", enabled: true, version: 1, evidence_files: null,
};

beforeEach(() => {
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input).pathname;
    const body =
      path === "/skills/sk1" ? skill
      : path === "/skills/sk1/context" ? { entries: [], inherited: [], repos: [], budget: { total_tokens: 8000, per_document_tokens: 4000 } }
      : [];
    return new Response(JSON.stringify(body), { status: 200 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("skill page Context tab", () => {
  it("opens the Context tab named by ?tab=context", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ context, skills }}>
        <Providers>
          <Page />
        </Providers>
      </NextIntlClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Project context" })).toBeInTheDocument();
  });
});
