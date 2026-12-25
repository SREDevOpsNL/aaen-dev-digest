import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import context from "../../../../../messages/en/context.json";
import skills from "../../../../../messages/en/skills.json";

vi.mock("@/lib/hooks/project-context", () => ({
  useAgentContext: () => ({ data: undefined, isError: false }),
  useSkillContext: (id: string | null) => ({
    data: id ? { entries: [], inherited: [], repos: [], budget: { total_tokens: 8000, per_document_tokens: 4000 } } : undefined,
    isError: false,
  }),
  useSetAgentContext: () => ({ mutate: vi.fn(), isPending: false }),
  useSetSkillContext: () => ({ mutate: vi.fn(), isPending: false }),
  useContextListing: () => ({ data: undefined }),
}));

import { SkillEditor } from "./SkillEditor";

afterEach(cleanup);

const SKILL: Skill = {
  id: "sk1",
  name: "Rules",
  description: "",
  type: "rubric",
  source: "manual",
  body: "body",
  enabled: true,
  version: 1,
  evidence_files: null,
};

describe("Skill editor", () => {
  it("renders the Context tab", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ context, skills }}>
        <SkillEditor skill={SKILL} tab="context" onTab={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Context" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Project context" })).toBeInTheDocument();
  });
});
