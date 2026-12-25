import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../messages/en/context.json";
import { DocPreview } from "./DocPreview";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const GITHUB_URL = `https://github.com/acme/app/blob/${SHA}/docs/guides/a%20b.md`;

const BODY = [
  "# Heading",
  "<script>window.pwned = true</script>",
  '<img src="x" onerror="window.pwned = true">',
  "[js](javascript:alert(1)) [data](data:text/html,x)",
  '<a href="javascript:alert(2)">raw</a>',
  "[rel](../other.md) [ext](https://example.com/x)",
  "![diagram of flow](https://evil.example/pixel.png)",
  "- [x] done",
].join("\n\n");

function renderPreview(status: number, payload: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(payload), { status }));
  vi.stubGlobal("fetch", fetchMock);
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ context: messages }}>
        <DocPreview repoId="r1" path="docs/guides/a b.md" commitSha={SHA} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...view, fetchMock };
}

const file = { path: "docs/guides/a b.md", commit_sha: SHA, body: BODY, tokens: 1240, github_url: GITHUB_URL };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DocPreview", () => {
  it("renders raw HTML as inert text and keeps unsafe links without an href", async () => {
    const { container } = renderPreview(200, file);
    await screen.findByRole("heading", { name: "Heading" });

    expect(container.querySelector("script, img, iframe")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    // Raw HTML blocks become bare text nodes: visible as typed, never elements.
    expect(container).toHaveTextContent("<script>window.pwned = true</script>");
    expect(container).toHaveTextContent('<img src="x" onerror="window.pwned = true">');
    // Assert on the element: an <a> without href has no link role.
    for (const label of ["js", "data"]) {
      const node = screen.getByText(label);
      expect(node.closest("a")).toBeNull();
    }
    for (const anchor of container.querySelectorAll("a")) {
      expect(anchor.getAttribute("href")).toMatch(/^https:\/\//);
    }
  });

  it("points relative links at the pinned blob, opens links safely and shows images as alt text", async () => {
    renderPreview(200, file);
    const relative = await screen.findByRole("link", { name: "rel" });
    expect(relative).toHaveAttribute("href", `https://github.com/acme/app/blob/${SHA}/docs/other.md`);
    const external = screen.getByRole("link", { name: "ext" });
    expect(external).toHaveAttribute("href", "https://example.com/x");
    expect(external).toHaveAttribute("target", "_blank");
    expect(external).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("diagram of flow").tagName).toBe("SPAN");
  });

  it("is read-only, shows the token count and links to GitHub at the pinned commit", async () => {
    renderPreview(200, file);
    expect(await screen.findByRole("link", { name: "Open in GitHub" })).toHaveAttribute("href", GITHUB_URL);
    expect(screen.getByText("1,240 tokens")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });

  it("strips a disguised scheme before the link rules see it", async () => {
    // The tab is percent-encoded, so `resolveDocHref` alone would read a relative path.
    renderPreview(200, { ...file, body: "[sneaky](java&#9;script:alert(1))" });
    expect((await screen.findByText("sneaky")).closest("a")).toBeNull();
  });

  it("sends a heading fragment to the blob at the pinned commit, without the link title", async () => {
    renderPreview(200, { ...file, body: `[top](#top "Sign in here")` });
    const link = await screen.findByRole("link", { name: "top" });
    expect(link).toHaveAttribute("href", `${GITHUB_URL}#top`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).not.toHaveAttribute("title");
  });

  it("keeps each open preview's footnote links and ids to itself", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ...file, body: "Claim.[^1]\n\n[^1]: Source." })));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ context: messages }}>
          <DocPreview repoId="r1" path="a.md" commitSha={SHA} />
          <DocPreview repoId="r1" path="b.md" commitSha={SHA} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole("link", { name: "1" })).toHaveLength(2));
    const references = screen.getAllByRole("link", { name: "1" });
    expect(references[0]!.id).not.toBe(references[1]!.id);
    for (const reference of references) {
      const preview = within(reference.closest("section[aria-label]")!);
      const note = document.getElementById(reference.getAttribute("href")!.slice(1))!;
      const back = preview.getByRole("link", { name: /back to reference/i });
      expect(reference).toHaveAttribute("data-footnote-ref");
      expect(reference).not.toHaveAttribute("target");
      expect(reference.closest("section[aria-label]")).toContainElement(note);
      expect(back).toHaveAttribute("href", `#${reference.id}`);
      expect(back).not.toHaveAttribute("target");
    }
  });

  it("says the document was not found at the short sha", async () => {
    renderPreview(404, { error: { code: "not_found", message: "Document not found", details: { commit_sha: "fedcba9876543210" } } });
    expect(await screen.findByText("not found at fedcba9")).toBeInTheDocument();
  });
});
