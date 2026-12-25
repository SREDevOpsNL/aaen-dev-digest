/* hooks/project-context.ts — Project Context (SPEC-06): a repository's Markdown
   documents and the ordered lists attached to agents and skills. */
"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type {
  ContextAttachmentInput,
  ContextAttachments,
  ContextFilePreview,
  ContextListing,
  PutContextBody,
} from "@devdigest/shared";
import { api } from "../api";

export type ContextOwnerKind = "agent" | "skill";

/** While the clone job runs, poll until the listing appears. */
const CLONING_POLL_MS = 3000;

const ownerKey = (kind: ContextOwnerKind, id: string | null | undefined) => [`${kind}-context`, id];
const ownerPath = (kind: ContextOwnerKind, id: string) => `/${kind}s/${id}/context`;

/** Refresh is `refetch`: the server lists again at the clone's current HEAD. */
export function useContextListing(repoId: string | null | undefined) {
  return useQuery({
    queryKey: ["context-listing", repoId],
    queryFn: () => api.get<ContextListing>(`/repos/${repoId}/context`),
    enabled: !!repoId,
    refetchInterval: (query) => (query.state.data?.state === "cloning" ? CLONING_POLL_MS : false),
  });
}

/** `commitSha` is part of the key only: a listing at a new HEAD reads the file again. */
export function useContextFile(
  repoId: string | null | undefined,
  path: string | null | undefined,
  commitSha?: string | null,
) {
  return useQuery({
    queryKey: ["context-file", repoId, path, commitSha ?? null],
    queryFn: () =>
      api.get<ContextFilePreview>(`/repos/${repoId}/context/file?${new URLSearchParams({ path: path! })}`),
    enabled: !!repoId && !!path,
    // A 404 or 422 will not change on retry.
    retry: false,
  });
}

function useOwnerContextQuery(kind: ContextOwnerKind, id: string | null | undefined) {
  return useQuery({
    queryKey: ownerKey(kind, id),
    queryFn: () => api.get<ContextAttachments>(ownerPath(kind, id!)),
    enabled: !!id,
    // Skill links and enabled flags change what an agent inherits.
    refetchOnMount: "always",
  });
}

/** What a saved list changes: the owner's list, "used by" counts and inherited rows. */
function afterSave(qc: QueryClient, kind: ContextOwnerKind, id: string, data: ContextAttachments) {
  qc.setQueryData(ownerKey(kind, id), data);
  void qc.invalidateQueries({ queryKey: ownerKey(kind, id) });
  void qc.invalidateQueries({ queryKey: ["context-listing"] });
  if (kind === "skill") void qc.invalidateQueries({ queryKey: ["agent-context"] });
}

const putDocs = (kind: ContextOwnerKind, id: string, docs: ContextAttachmentInput[]) =>
  api.put<ContextAttachments>(ownerPath(kind, id), { docs } satisfies PutContextBody);

function useSetOwnerContext(kind: ContextOwnerKind, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (docs: ContextAttachmentInput[]) => putDocs(kind, id, docs),
    onSuccess: (data) => afterSave(qc, kind, id, data),
  });
}

export const useAgentContext = (agentId: string | null | undefined) => useOwnerContextQuery("agent", agentId);
export const useSetAgentContext = (agentId: string) => useSetOwnerContext("agent", agentId);
export const useSkillContext = (skillId: string | null | undefined) => useOwnerContextQuery("skill", skillId);
export const useSetSkillContext = (skillId: string) => useSetOwnerContext("skill", skillId);

export interface AttachContextDocInput {
  kind: ContextOwnerKind;
  ownerId: string;
  doc: ContextAttachmentInput;
}

/**
 * Append one document to an agent's or skill's stored list: read the list, then
 * save it with the document at the end. Nothing is written if it is already there.
 */
export function useAttachContextDoc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, ownerId, doc }: AttachContextDocInput) => {
      const current = await api.get<ContextAttachments>(ownerPath(kind, ownerId));
      const docs = current.entries.map(({ repo_id, path }) => ({ repo_id, path }));
      if (docs.some((d) => d.repo_id === doc.repo_id && d.path === doc.path)) {
        return { added: false, data: current };
      }
      return { added: true, data: await putDocs(kind, ownerId, [...docs, doc]) };
    },
    onSuccess: ({ data }, { kind, ownerId }) => afterSave(qc, kind, ownerId, data),
  });
}
