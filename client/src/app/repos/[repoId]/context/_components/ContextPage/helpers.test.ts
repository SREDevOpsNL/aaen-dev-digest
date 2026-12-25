import { describe, expect, it } from "vitest";
import { filterByPath, githubRepoUrl, groupByFolder } from "./helpers";

const docs = ["specs/b.md", "README.md", "docs/z.md", "specs/a.md", "docs/api/x.md"].map((path) => ({ path }));

describe("Project Context helpers", () => {
  it("groups by folder, sorting folders and paths", () => {
    expect(groupByFolder(docs).map((g) => [g.folder, g.items.map((d) => d.path)])).toEqual([
      ["", ["README.md"]],
      ["docs", ["docs/z.md"]],
      ["docs/api", ["docs/api/x.md"]],
      ["specs", ["specs/a.md", "specs/b.md"]],
    ]);
  });

  it("filters by path substring, ignoring case", () => {
    expect(filterByPath(docs, "SPECS/").map((d) => d.path)).toEqual(["specs/b.md", "specs/a.md"]);
  });

  it("encodes the repository link", () => {
    expect(githubRepoUrl("acme/app x")).toBe("https://github.com/acme/app%20x");
  });
});
