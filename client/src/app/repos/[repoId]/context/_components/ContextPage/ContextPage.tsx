/* ContextPage — a repository's Markdown documents: grouped list, read-only
   preview, "used by" and "Attach to…". The selection lives in ?path=. */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { ContextListing } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { DocPreview } from "@/components/project-context/DocPreview";
import { shortSha } from "@/components/project-context/helpers";
import { RepoNotFound } from "@/components/repo-not-found";
import { useRefreshRepo } from "@/lib/hooks/core";
import { useContextListing } from "@/lib/hooks/project-context";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { AttachMenu } from "../AttachMenu/AttachMenu";
import { UsedByPopover } from "../UsedByPopover/UsedByPopover";
import { filterByPath, githubRepoUrl, groupByFolder } from "./helpers";
import { s } from "./styles";

export function ContextPage() {
  const t = useTranslations("context");
  const { repoId } = useParams<{ repoId: string }>();
  const { repos } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const listing = useContextListing(repoId);
  const reclone = useRefreshRepo();
  const repo = repos.find((r) => r.id === repoId);
  const crumb = [...(repo ? [{ label: repo.full_name, mono: true }] : []), { label: t("title") }];

  if (repoNotFound) return <AppShell crumb={crumb}><RepoNotFound /></AppShell>;

  const data = listing.data;
  const body = () => {
    if (listing.isLoading) return <Skeleton height={240} />;
    if (!data) return <ErrorState title={t("loadError")} body={listing.error?.message} onRetry={() => void listing.refetch()} />;
    if (data.state === "cloning") return <EmptyState icon="GitBranch" title={t("cloning")} body={t("cloningBody")} />;
    if (data.state === "unavailable") {
      return (
        <EmptyState
          icon="AlertTriangle"
          title={t("unavailable.title")}
          body={
            <>
              <p style={{ marginBottom: 12 }}>{t("unavailable.body")}</p>
              <Button icon="RefreshCw" loading={reclone.isPending} onClick={() => reclone.mutate(repoId, { onSuccess: () => void listing.refetch() })}>
                {t("unavailable.reclone")}
              </Button>
            </>
          }
        />
      );
    }
    if (data.docs.length === 0 && data.not_attachable.length === 0 && data.not_listed_count === 0) {
      return (
        <EmptyState
          icon="FileText"
          title={t("empty.title")}
          body={
            repo && (
              <a href={githubRepoUrl(repo.full_name)} target="_blank" rel="noopener noreferrer" style={s.link}>
                {t("empty.github")}
              </a>
            )
          }
        />
      );
    }
    return <Documents repoId={repoId} listing={data} />;
  };

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.header}>
          <h1 style={s.heading}>{t("title")}</h1>
          <Button icon="RefreshCw" loading={listing.isFetching} onClick={() => void listing.refetch()}>
            {t("refresh")}
          </Button>
        </div>
        <p style={s.muted}>{t("subtitle")}</p>
        {body()}
      </div>
    </AppShell>
  );
}

function Documents({ repoId, listing }: { repoId: string; listing: ContextListing }) {
  const t = useTranslations("context");
  const format = useFormatter();
  const router = useRouter();
  const search = useSearchParams();
  const [query, setQuery] = React.useState("");
  const firstPath = groupByFolder(listing.docs)[0]?.items[0]?.path;
  const selected = search.get("path") ?? firstPath;
  const groups = groupByFolder(filterByPath(listing.docs, query));
  const notAttachable = filterByPath(listing.not_attachable, query);

  const select = (path: string) =>
    router.replace(`/repos/${repoId}/context?${new URLSearchParams({ path })}`, { scroll: false });

  return (
    <>
      <div style={s.columns}>
        <div style={s.list}>
          <input style={s.filter} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("filter")} aria-label={t("filter")} />
          {groups.length === 0 && notAttachable.length === 0 && <p style={s.muted}>{t("noMatches")}</p>}
          {groups.map((group) => (
            <div key={group.folder}>
              <h2 className="mono" style={s.folder}>{group.folder || t("rootFolder")}</h2>
              <ul style={s.rows} aria-label={group.folder || t("rootFolder")}>
                {group.items.map((doc) => (
                  <li key={doc.path} style={s.row(doc.path === selected)}>
                    <button type="button" className="mono" style={s.select} aria-current={doc.path === selected ? "true" : undefined} onClick={() => select(doc.path)}>
                      {doc.path.slice(group.folder ? group.folder.length + 1 : 0)}
                    </button>
                    <span style={s.tokens}>{t("tokens", { count: doc.tokens })}</span>
                    <div style={s.actions}>
                      <UsedByPopover path={doc.path} usedBy={doc.used_by} />
                      <AttachMenu repoId={repoId} path={doc.path} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {notAttachable.length > 0 && (
            <div>
              <h2 style={s.folder}>{t("notAttachable.title")}</h2>
              <ul style={s.rows} aria-label={t("notAttachable.title")}>
                {notAttachable.map((doc) => (
                  <li key={doc.path} style={s.row(false)}>
                    <span className="mono" style={{ ...s.select, cursor: "default" }}>{doc.path}</span>
                    <span style={s.tokens}>{t(`notAttachable.${doc.reason}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div style={s.preview}>
          {selected && <DocPreview key={selected} repoId={repoId} path={selected} commitSha={listing.commit_sha} />}
        </div>
      </div>
      <footer style={s.footer}>
        <span>
          {t("footer.summary", {
            files: listing.totals.files,
            tokens: listing.totals.tokens,
            sha: listing.commit_sha ? shortSha(listing.commit_sha) : "—",
          })}
        </span>
        <span>
          {listing.last_synced_at
            ? t("footer.lastSync", { time: format.dateTime(new Date(listing.last_synced_at), { dateStyle: "medium", timeStyle: "short" }) })
            : t("footer.neverSynced")}
        </span>
        {listing.not_listed_count > 0 && <span>{t("footer.notListed", { count: listing.not_listed_count })}</span>}
      </footer>
    </>
  );
}
