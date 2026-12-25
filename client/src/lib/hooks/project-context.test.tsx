import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useAttachContextDoc,
  useContextFile,
  useContextListing,
  useSetAgentContext,
  useSetSkillContext,
} from "./project-context";

const attachments = { entries: [{ repo_id: "r1", path: "a.md", position: 0, present: true, tokens: 1 }], inherited: [], repos: [], budget: { total_tokens: 8000, per_document_tokens: 4000 } };
const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(attachments), { status: 200 }));

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup<T>(hook: () => T) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const view = renderHook(hook, {
    wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  });
  return { ...view, invalidate };
}

const calls = () => fetchMock.mock.calls.map(([url, init]) => [init?.method ?? "GET", String(url).replace(/^https?:\/\/[^/]+/, ""), init?.body]);

describe("project context hooks", () => {
  it("lists a repository and lists it again on refetch", async () => {
    const { result } = setup(() => useContextListing("r1"));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await result.current.refetch();
    expect(calls()).toEqual([
      ["GET", "/repos/r1/context", undefined],
      ["GET", "/repos/r1/context", undefined],
    ]);
  });

  it("URL-encodes the previewed path", async () => {
    const { result } = setup(() => useContextFile("r1", "docs/a b&c=#.md"));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const url = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(url.pathname).toBe("/repos/r1/context/file");
    expect(url.searchParams.get("path")).toBe("docs/a b&c=#.md");
    expect([...url.searchParams.keys()]).toEqual(["path"]);
  });

  it.each([
    ["agent", useSetAgentContext, "/agents/x/context"],
    ["skill", useSetSkillContext, "/skills/x/context"],
  ] as const)("PUTs the whole %s list and invalidates the owner and the listings", async (kind, useHook, path) => {
    const { result, invalidate } = setup(() => useHook("x"));
    await result.current.mutateAsync([{ repo_id: "r1", path: "b.md" }]);
    expect(calls()).toEqual([["PUT", path, JSON.stringify({ docs: [{ repo_id: "r1", path: "b.md" }] })]]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [`${kind}-context`, "x"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["context-listing"] });
  });

  it("appends to the stored list, and writes nothing for a document already there", async () => {
    const { result } = setup(() => useAttachContextDoc());
    await result.current.mutateAsync({ kind: "agent", ownerId: "x", doc: { repo_id: "r1", path: "b.md" } });
    expect(calls()[1]).toEqual(["PUT", "/agents/x/context", JSON.stringify({ docs: [{ repo_id: "r1", path: "a.md" }, { repo_id: "r1", path: "b.md" }] })]);

    fetchMock.mockClear();
    const again = await result.current.mutateAsync({ kind: "agent", ownerId: "x", doc: { repo_id: "r1", path: "a.md" } });
    expect(again.added).toBe(false);
    expect(calls()).toEqual([["GET", "/agents/x/context", undefined]]);
  });
});
