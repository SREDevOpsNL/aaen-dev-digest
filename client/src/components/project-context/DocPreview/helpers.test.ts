import { describe, expect, it } from "vitest";
import { resolveDocHref } from "./helpers";

const ROOT = "https://github.com/acme/app/blob/abc123/";
const DOC = `${ROOT}docs/guides/a.md`;

describe("resolveDocHref", () => {
  it("resolves relative links against the document's folder at the pinned commit", () => {
    expect(resolveDocHref("b.md", DOC)).toBe(`${ROOT}docs/guides/b.md`);
    expect(resolveDocHref("../../README.md#top", DOC)).toBe(`${ROOT}README.md#top`);
    expect(resolveDocHref("/specs/s.md", DOC)).toBe(`${ROOT}specs/s.md`);
    expect(resolveDocHref("my file é.md", DOC)).toBe(`${ROOT}docs/guides/my%20file%20%C3%A9.md`);
    expect(resolveDocHref("-dash.md", DOC)).toBe(`${ROOT}docs/guides/-dash.md`);
  });

  it("keeps only the fragments the preview generated in the page", () => {
    expect(resolveDocHref("#dd-r0-fn-1", DOC, "dd-r0-")).toBe("#dd-r0-fn-1");
    expect(resolveDocHref("#top", DOC, "dd-r0-")).toBe(`${DOC}#top`);
    expect(resolveDocHref("#top", DOC)).toBe(`${DOC}#top`);
    expect(resolveDocHref("#user-content-fn-1", DOC, "dd-r0-")).toBe(`${DOC}#user-content-fn-1`);
  });

  it("keeps links that climb out of the commit, and unsafe schemes, inert", () => {
    expect(resolveDocHref("../../../../../evil/repo", DOC)).toBeNull();
    expect(resolveDocHref("JavaScript:alert(1)", DOC)).toBeNull();
    expect(resolveDocHref(" data:text/html,x", DOC)).toBeNull();
    expect(resolveDocHref("vbscript:x", DOC)).toBeNull();
    expect(resolveDocHref("http://", DOC)).toBeNull();
  });

  it("passes external links through", () => {
    expect(resolveDocHref("https://example.com/a", DOC)).toBe("https://example.com/a");
    expect(resolveDocHref("//example.com/a", DOC)).toBe("https://example.com/a");
    expect(resolveDocHref("mailto:a@example.com", DOC)).toBe("mailto:a@example.com");
  });

  it.each(["http:/settings", "http:agents", "HTTP:/settings"])(
    "never lets %s resolve against the studio origin",
    (href) => {
      const target = resolveDocHref(href, DOC)!;
      const studio = "http://localhost:3000/repos/r1/context";
      expect(new URL(target, studio).origin).not.toBe(new URL(studio).origin);
    },
  );
});
