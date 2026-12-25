/* DocPreview — read-only rendering of one repository document. The body is
   untrusted: no rehype-raw (raw HTML stays text), no image is ever requested,
   and unsafe link schemes are inert. */
"use client";

import React from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useContextFile } from "@/lib/hooks/project-context";
import { shortSha } from "../helpers";
import { resolveDocHref } from "./helpers";

const s = {
  head: { display: "flex", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" },
  path: { fontSize: 13, fontWeight: 600, overflowWrap: "anywhere" },
  muted: { color: "var(--text-muted)", fontSize: 13 },
  link: { color: "var(--accent-text)", textDecoration: "underline" },
  body: {
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    borderRadius: 9,
    padding: 20,
    fontSize: 14,
    lineHeight: 1.6,
    overflowWrap: "anywhere",
    whiteSpace: "normal",
  },
} satisfies Record<string, React.CSSProperties>;

function components(githubUrl: string, inPagePrefix: string): Components {
  return {
    // `id` and the data attributes are how footnotes jump there and back.
    a: ({ children, href, ...props }) => {
      const rest = { ...props };
      delete rest.node;
      // A link title would be a tooltip the document chose, not the destination.
      delete rest.title;
      const target = href ? resolveDocHref(href, githubUrl, inPagePrefix) : null;
      if (!target) return <span>{children}</span>;
      const external = !target.startsWith("#");
      return (
        <a {...rest} href={target} {...(external && { target: "_blank", rel: "noopener noreferrer" })} style={s.link}>
          {children}
        </a>
      );
    },
    img: ({ alt }) => <span style={s.muted}>{alt}</span>,
  };
}

export function DocPreview({
  repoId,
  path,
  commitSha,
}: {
  repoId: string;
  path: string;
  commitSha: string | null;
}) {
  const t = useTranslations("context");
  const file = useContextFile(repoId, path, commitSha);
  // Several previews can be open at once: each needs its own footnote ids.
  const idPrefix = `dd-${React.useId().replace(/[^A-Za-z0-9_-]/g, "")}-`;

  if (file.isLoading) return <Skeleton height={240} />;
  if (file.isError || !file.data) {
    const error = file.error;
    if (error instanceof ApiError && error.status === 404) {
      const details = error.details as { commit_sha?: string } | undefined;
      const sha = details?.commit_sha ?? commitSha;
      return (
        <p role="status" style={s.muted}>
          {sha ? t("preview.notFound", { sha: shortSha(sha) }) : t("preview.notFoundNoSha")}
        </p>
      );
    }
    return <ErrorState title={t("preview.loadError")} body={error?.message} onRetry={() => void file.refetch()} />;
  }

  const doc = file.data;
  return (
    <section aria-label={t("preview.label", { path: doc.path })}>
      <div style={s.head}>
        <span className="mono" style={s.path}>{doc.path}</span>
        <span style={s.muted}>{t("tokens", { count: doc.tokens })}</span>
        <a href={doc.github_url} target="_blank" rel="noopener noreferrer" style={{ ...s.link, fontSize: 13, marginLeft: "auto" }}>
          {t("preview.openInGithub")}
        </a>
      </div>
      <div className="dd-md" style={s.body}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          // Two layers: this strips unsafe schemes, then the custom `a` allows
          // fewer still and makes each URL absolute. `img` never uses its URL.
          urlTransform={defaultUrlTransform}
          remarkRehypeOptions={{ clobberPrefix: idPrefix }}
          components={components(doc.github_url, idPrefix)}
        >
          {doc.body}
        </ReactMarkdown>
      </div>
    </section>
  );
}
