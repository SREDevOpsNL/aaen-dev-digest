/* ContextTab — the ordered Project Context list of an agent or a skill, shared by
   both editors. Every change saves the whole list; while saving, the list shows
   what was submitted, and on failure it falls back to the stored one (the app's
   mutation toast gives the server's reason). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type {
  ContextAttachmentInput,
  ContextAttachmentRepo,
  ContextAttachments,
  ContextListing,
} from "@devdigest/shared";
import { DocPreview } from "../DocPreview";
import { shortSha } from "../helpers";
import {
  useAgentContext,
  useContextListing,
  useSetAgentContext,
  useSetSkillContext,
  useSkillContext,
  type ContextOwnerKind,
} from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { groupByRepo, MAX_ATTACHED_DOCS, moveWithinRepo, pendingEntries, toInput, type RepoGroup } from "./helpers";
import { s } from "./styles";

export function ContextTab({ kind, ownerId }: { kind: ContextOwnerKind; ownerId: string }) {
  const t = useTranslations("context");
  const agent = useAgentContext(kind === "agent" ? ownerId : null);
  const skill = useSkillContext(kind === "skill" ? ownerId : null);
  const saveAgent = useSetAgentContext(ownerId);
  const saveSkill = useSetSkillContext(ownerId);
  const list = kind === "agent" ? agent : skill;
  const save = kind === "agent" ? saveAgent : saveSkill;

  if (list.isError) return <ErrorState title={t("tab.loadError")} body={list.error.message} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Skeleton height={160} />;
  return <Editor data={list.data} saving={save.isPending} pending={save.isPending ? save.variables : undefined} onSave={save.mutate} />;
}

function Editor({
  data,
  saving,
  pending,
  onSave,
}: {
  data: ContextAttachments;
  saving: boolean;
  pending: ContextAttachmentInput[] | undefined;
  onSave: (docs: ContextAttachmentInput[]) => void;
}) {
  const t = useTranslations("context");
  const { repoId: activeRepoId } = useActiveRepo();
  const [chosen, setChosen] = React.useState<string>();
  const known = (id: string | null | undefined) => (data.repos.some((r) => r.repo_id === id) ? id : undefined);
  const repoId = known(chosen) ?? known(activeRepoId) ?? known(data.entries[0]?.repo_id) ?? data.repos[0]?.repo_id;
  const listing = useContextListing(repoId);

  const entries = pending
    ? pendingEntries(pending, data.entries, (doc) =>
        doc.repo_id === listing.data?.repo_id
          ? (listing.data.docs.find((d) => d.path === doc.path)?.tokens ?? null)
          : null,
      )
    : data.entries;
  const docs = entries.map(toInput);
  const groups = groupByRepo(entries, data.inherited);

  return (
    <div style={s.wrap}>
      <h2 style={{ fontSize: 16, fontWeight: 700 }}>{t("tab.title")}</h2>
      <p style={s.notice}>{t("providerNotice")}</p>

      <h3 style={s.heading}>{t("tab.attached")}</h3>
      {groups.length === 0 && <p style={s.muted}>{t("tab.none")}</p>}
      {groups.map((group) => (
        <Group
          key={group.repoId}
          group={group}
          repo={data.repos.find((r) => r.repo_id === group.repoId)}
          budget={data.budget}
          docs={docs}
          saving={saving}
          onSave={onSave}
        />
      ))}

      <h3 style={s.heading}>{t("tab.browse")}</h3>
      {repoId ? (
        <>
          <label style={{ ...s.muted, display: "inline-flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            {t("tab.repo")}
            <select style={s.control} value={repoId} onChange={(e) => setChosen(e.target.value)}>
              {data.repos.map((r) => (
                <option key={r.repo_id} value={r.repo_id}>{r.full_name}</option>
              ))}
            </select>
          </label>
          <Browse
            key={repoId}
            repoId={repoId}
            listing={listing.data}
            error={listing.error?.message}
            onRetry={() => void listing.refetch()}
            docs={docs}
            saving={saving}
            onSave={onSave}
          />
        </>
      ) : (
        <p style={s.muted}>{t("tab.noRepos")}</p>
      )}
      <p aria-live="polite" style={{ ...s.muted, marginTop: 14 }}>{saving ? t("tab.saving") : t("tab.autoSaved")}</p>
    </div>
  );
}

function Group({
  group,
  repo,
  budget,
  docs,
  saving,
  onSave,
}: {
  group: RepoGroup;
  repo: ContextAttachmentRepo | undefined;
  budget: ContextAttachments["budget"];
  docs: ContextAttachmentInput[];
  saving: boolean;
  onSave: (docs: ContextAttachmentInput[]) => void;
}) {
  const t = useTranslations("context");
  const name = repo?.full_name ?? group.repoId;
  const commitSha = repo?.commit_sha ?? null;
  const shared = { repoId: group.repoId, commitSha, perDocument: budget.per_document_tokens };

  return (
    <section aria-label={name}>
      <div style={s.groupHead}>
        <h4 className="mono" style={{ fontSize: 13, fontWeight: 700 }}>{name}</h4>
        <span style={s.muted}>{t("tab.groupTotal", { count: group.total })}</span>
        {repo && repo.state !== "ready" && (
          <span style={s.warning}>{t(repo.state === "cloning" ? "tab.repoCloning" : "tab.repoUnavailable")}</span>
        )}
      </div>
      {group.total > budget.total_tokens && (
        <p style={{ ...s.warning, marginBottom: 8 }}>{t("tab.overTotal", { budget: budget.total_tokens })}</p>
      )}
      <ul style={s.rows}>
        {group.own.map((entry, index) => {
          const doc = toInput(entry);
          const move = (direction: -1 | 1) => {
            const next = moveWithinRepo(docs, doc, direction);
            if (next) onSave(next);
          };
          return (
            <Row key={entry.path} {...shared} path={entry.path} present={entry.present} tokens={entry.tokens}>
              <button type="button" style={s.button} aria-label={t("tab.moveUp", { path: entry.path })} disabled={saving || index === 0} onClick={() => move(-1)}>
                <Icon.ArrowUp size={13} />
              </button>
              <button type="button" style={s.button} aria-label={t("tab.moveDown", { path: entry.path })} disabled={saving || index === group.own.length - 1} onClick={() => move(1)}>
                <Icon.ArrowDown size={13} />
              </button>
              <button
                type="button"
                style={s.button}
                aria-label={t("tab.remove", { path: entry.path })}
                disabled={saving}
                onClick={() => onSave(docs.filter((d) => d.repo_id !== doc.repo_id || d.path !== doc.path))}
              >
                {t("tab.removeShort")}
              </button>
            </Row>
          );
        })}
        {group.inherited.map((entry) => (
          <Row key={`skill:${entry.path}`} {...shared} path={entry.path} present={entry.present} tokens={entry.tokens} note={t("tab.fromSkill", { name: entry.skill_name })} />
        ))}
      </ul>
    </section>
  );
}

/** One document: tokens, warnings and a preview toggle, plus the caller's actions. */
function Row({
  repoId,
  commitSha,
  path,
  present,
  tokens,
  perDocument,
  note,
  children,
}: {
  repoId: string;
  commitSha: string | null;
  path: string;
  present: boolean;
  tokens: number | null;
  perDocument: number;
  note?: string;
  children?: React.ReactNode;
}) {
  const t = useTranslations("context");
  const [open, setOpen] = React.useState(false);
  // Without a readable clone nothing is known about the document.
  const missing = !present && commitSha !== null;

  return (
    <li style={s.item}>
      <div style={s.row}>
        <span className="mono" style={s.path}>{path}</span>
        {note && <span style={s.muted}>{note}</span>}
        {tokens !== null && <span style={s.muted}>{t("tokens", { count: tokens })}</span>}
        {present && (
          <button type="button" style={s.button} aria-expanded={open} aria-label={t("tab.preview", { path })} onClick={() => setOpen((o) => !o)}>
            {open ? t("tab.closePreview") : t("tab.previewShort")}
          </button>
        )}
        {children}
      </div>
      {missing && <p style={s.warning}>{t("tab.missing", { sha: shortSha(commitSha) })}</p>}
      {present && tokens === null && commitSha !== null && <p style={s.warning}>{t("tab.notAttachable")}</p>}
      {tokens !== null && tokens > perDocument && <p style={s.warning}>{t("tab.overDocument", { budget: perDocument })}</p>}
      {open && present && (
        <div style={s.preview}>
          <DocPreview repoId={repoId} path={path} commitSha={commitSha} />
        </div>
      )}
    </li>
  );
}

function Browse({
  repoId,
  listing,
  error,
  onRetry,
  docs,
  saving,
  onSave,
}: {
  repoId: string;
  listing: ContextListing | undefined;
  error: string | undefined;
  onRetry: () => void;
  docs: ContextAttachmentInput[];
  saving: boolean;
  onSave: (docs: ContextAttachmentInput[]) => void;
}) {
  const t = useTranslations("context");
  const [query, setQuery] = React.useState("");
  const [preview, setPreview] = React.useState<string>();

  if (!listing) return error ? <ErrorState title={t("loadError")} body={error} onRetry={onRetry} /> : <Skeleton height={80} />;
  if (listing.state !== "ready") {
    return <p style={s.muted}>{t(listing.state === "cloning" ? "tab.repoCloning" : "tab.repoUnavailable")}</p>;
  }
  const attached = new Set(docs.filter((d) => d.repo_id === repoId).map((d) => d.path));
  const q = query.trim().toLowerCase();
  const available = listing.docs.filter((d) => !attached.has(d.path) && d.path.toLowerCase().includes(q));
  const full = docs.length >= MAX_ATTACHED_DOCS;

  return (
    <div>
      <input style={{ ...s.control, width: "100%", marginBottom: 8 }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("tab.filter")} aria-label={t("tab.filter")} />
      {full && <p style={s.warning}>{t("tab.limit", { max: MAX_ATTACHED_DOCS })}</p>}
      {available.length === 0 && <p style={s.muted}>{t("tab.nothingToAdd")}</p>}
      <ul style={s.rows}>
        {available.map((doc) => (
          <li key={doc.path} style={s.item}>
            <div style={s.row}>
              <span className="mono" style={s.path}>{doc.path}</span>
              <span style={s.muted}>{t("tokens", { count: doc.tokens })}</span>
              <button type="button" style={s.button} aria-expanded={preview === doc.path} aria-label={t("tab.preview", { path: doc.path })} onClick={() => setPreview(preview === doc.path ? undefined : doc.path)}>
                {preview === doc.path ? t("tab.closePreview") : t("tab.previewShort")}
              </button>
              <button type="button" style={s.button} aria-label={t("tab.add", { path: doc.path })} disabled={saving || full} onClick={() => onSave([...docs, { repo_id: repoId, path: doc.path }])}>
                {t("tab.addShort")}
              </button>
            </div>
            {preview === doc.path && (
              <div style={s.preview}>
                <DocPreview repoId={repoId} path={doc.path} commitSha={listing.commit_sha} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
