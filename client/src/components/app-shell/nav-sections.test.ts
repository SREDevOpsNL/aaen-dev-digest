import { describe, expect, it } from "vitest";
import { NAV, resolveHref } from "@devdigest/ui";

// nav.ts is vendored, but its data is the one sanctioned edit (AGENTS.md "Do not touch").
describe("sidebar navigation sections", () => {
  it("groups Conventions, Agents and Skills under SKILLS LAB, not WORKSPACE", () => {
    expect(NAV.map((group) => [group.section, group.items.map((item) => item.key)])).toEqual([
      ["WORKSPACE", ["pulls", "context"]],
      ["SKILLS LAB", ["conventions", "agents", "skills"]],
    ]);
  });
});

describe("Project Context entry", () => {
  it("opens the current repository's context page", () => {
    const item = NAV.flatMap((group) => group.items).find((i) => i.key === "context");
    expect(item).toMatchObject({ label: "Project Context", href: "/repos/:repoId/context" });
    expect(resolveHref(item!.href, "r1")).toBe("/repos/r1/context");
  });
});
