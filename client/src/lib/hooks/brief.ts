/* hooks/brief.ts — PR Brief (SPEC-07): the stored brief, its generation, the
   blast data beside it, the reload of a PR snapshot that a generation replaced,
   and the opening of a file from the brief. Only `generate` costs a model call,
   and only a click calls it: no effect, query or retry here starts one. */
"use client";

import React from "react";
import {
  hashKey,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { BlastRadiusResponse, PrBriefView, PrDetail } from "@devdigest/shared";
import { api, ApiError } from "../api";
import type { DiffTarget } from "../diff-target";

export const briefKey = (prId: string | null | undefined) => ["pr-brief", prId] as const;
const blastKey = (prId: string | null | undefined) => ["pr-blast", prId] as const;
const generateKey = (prId: string | null | undefined) => ["pr-brief-generate", prId] as const;
const reloadKey = (prId: string | null | undefined) => ["pr-snapshot-reload", prId] as const;

/** The stored brief and its freshness. Reading never calls a model. */
export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKey(prId),
    queryFn: () => api.get<PrBriefView>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });
}

/**
 * Blast data of the commit on screen. A detail refresh can replace the stored
 * files just after this was read, so another head asks again.
 */
export function usePrBlast(prId: string | null | undefined, headSha: string) {
  return useQuery({
    queryKey: [...blastKey(prId), headSha],
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast-radius`),
    enabled: !!prId,
  });
}

// ---- Reload of a replaced PR snapshot --------------------------------------

export type SnapshotReload = "idle" | "loading" | "failed";

interface Reload {
  running: Promise<boolean> | null;
  /** The page still shows files the server has replaced. */
  failed: boolean;
  /** Stops watching for another successful load of the detail. */
  unwatch?: () => void;
}

const reloads = new WeakMap<QueryClient, Map<string, Reload>>();

function reloadOf(qc: QueryClient, prId: string): Reload {
  let byPr = reloads.get(qc);
  if (!byPr) reloads.set(qc, (byPr = new Map()));
  let reload = byPr.get(prId);
  if (!reload) byPr.set(prId, (reload = { running: null, failed: false }));
  return reload;
}

/**
 * Load the PR detail again and, only when that has finished, the brief, blast
 * and intent: the detail route may store a newer snapshot, so a brief view read
 * before it could still look fresh. Resolves false when the detail failed.
 */
export function reloadSnapshot(qc: QueryClient, prId: string): Promise<boolean> {
  const reload = reloadOf(qc, prId);
  qc.setQueryData<SnapshotReload>(reloadKey(prId), "loading");
  const running: Promise<boolean> = qc
    // A detail request already under way is cancelled: it can predate the refresh.
    .refetchQueries({ queryKey: ["pull", prId], exact: true }, { throwOnError: true })
    .then(
      // A paused (offline) refetch resolves at once, with nothing loaded.
      () => qc.getQueryState(["pull", prId])?.fetchStatus !== "paused",
      () => false,
    )
    .then((ok) => {
      // A later reload started meanwhile: that one decides.
      if (reload.running !== running) return ok;
      reload.running = null;
      settleReload(qc, prId, ok);
      return ok;
    });
  reload.running = running;
  return running;
}

function settleReload(qc: QueryClient, prId: string, ok: boolean): void {
  const reload = reloadOf(qc, prId);
  reload.unwatch?.();
  reload.unwatch = ok ? undefined : watchDetail(qc, prId);
  reload.failed = !ok;
  qc.setQueryData<SnapshotReload>(reloadKey(prId), ok ? "idle" : "failed");
  for (const queryKey of [briefKey(prId), blastKey(prId), ["pr-intent", prId]]) {
    void qc.invalidateQueries({ queryKey });
  }
}

/**
 * After a failed reload the detail can still be loaded by another way, such as
 * a refetch on remount or on reconnect. Such a fetch starts after the server
 * replaced the snapshot, so its files are not older. Cached data does not count.
 */
function watchDetail(qc: QueryClient, prId: string): () => void {
  const queryKey = ["pull", prId];
  const hash = hashKey(queryKey);
  const atFailure = qc.getQueryCache().find({ queryKey, exact: true });
  const loads = atFailure?.state.dataUpdateCount ?? 0;
  return qc.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.query.queryHash !== hash) return;
    // `manual` is a write into the cache, not a load.
    if (event.action.type !== "success" || event.action.manual) return;
    // Notifications are delivered late: skip one of an earlier load.
    if (event.query === atFailure && event.query.state.dataUpdateCount <= loads) return;
    if (!reloadOf(qc, prId).running) settleReload(qc, prId, true);
  });
}

/** Wait for a running reload, or repeat a failed one. False: the files are old. */
async function snapshotLoaded(qc: QueryClient, prId: string): Promise<boolean> {
  const reload = reloadOf(qc, prId);
  if (reload.running) {
    while (reload.running) await reload.running;
    return !reload.failed;
  }
  return reload.failed ? reloadSnapshot(qc, prId) : true;
}

export function useSnapshotReload(prId: string | null | undefined): SnapshotReload {
  const qc = useQueryClient();
  const { data } = useQuery<SnapshotReload>({
    queryKey: reloadKey(prId),
    queryFn: () => (prId && reloadOf(qc, prId).failed ? "failed" : "idle"),
    enabled: false,
  });
  return data ?? "idle";
}

// ---- Generation ------------------------------------------------------------

/** The failure says the server replaced the stored snapshot before it failed. */
function refreshedSnapshot(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return (err.details as { snapshot_refreshed?: unknown } | undefined)?.snapshot_refreshed === true;
}

/** State of the PR's latest generation, whichever component started it. */
function useLastGeneration(prId: string | null | undefined) {
  return useMutationState({
    filters: { mutationKey: generateKey(prId), exact: true },
    select: (m) => m.state,
  }).at(-1);
}

/** A generation of this PR's brief is running. */
export function useBriefGenerating(prId: string | null | undefined): boolean {
  return useLastGeneration(prId)?.status === "pending";
}

/**
 * Generate or regenerate. The state is read from the mutation cache, so it
 * stays when the block is left and opened again, and is gone after a reload.
 */
export function useGenerateBrief(prId: string) {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationKey: generateKey(prId),
    mutationFn: (id: string) => api.post<PrBriefView>(`/pulls/${id}/brief`),
    retry: false,
    onSuccess: async (view, id) => {
      // A read sent before the generation ended must not overwrite its result.
      await qc.cancelQueries({ queryKey: briefKey(id), exact: true });
      qc.setQueryData(briefKey(id), view);
      const loaded = qc.getQueryData<PrDetail>(["pull", id])?.head_sha;
      const moved = view.snapshot_sha !== null && loaded !== undefined && view.snapshot_sha !== loaded;
      // Not awaited: the reload has its own state, apart from "generating".
      if (view.snapshot_refreshed || moved) void reloadSnapshot(qc, id);
    },
    onError: (err, id) => {
      if (refreshedSnapshot(err)) void reloadSnapshot(qc, id);
    },
  });
  const last = useLastGeneration(prId);
  return {
    generate: () => mutation.mutate(prId),
    isGenerating: mutation.isPending || last?.status === "pending",
    error: last?.status === "error" ? (last.error as Error) : null,
  };
}

// ---- Opening a file from the brief -----------------------------------------

export interface OpenProblem {
  kind: "file_not_in_diff" | "reload_failed";
  target: DiffTarget;
}

/**
 * Open a Review focus item or a risk's file. The server can replace the snapshot
 * at any time (a generation from this page, another tab or before a reload), so
 * every activation first reads the brief view and reloads the PR detail when its
 * snapshot is not the loaded one. Only the latest activation counts; a change of
 * the address or leaving the page cancels it.
 */
export function useOpenDiffTarget(
  prId: string | null,
  address: string,
  navigate: (target: DiffTarget) => void,
) {
  const qc = useQueryClient();
  const turn = React.useRef(0);
  const [problem, setProblem] = React.useState<OpenProblem | null>(null);

  const cancel = () => {
    turn.current += 1;
    setProblem(null);
  };

  React.useEffect(() => {
    setProblem(null);
    return () => {
      turn.current += 1;
    };
  }, [prId, address]);

  const open = async (target: DiffTarget) => {
    if (!prId) return;
    cancel();
    const mine = turn.current;
    const superseded = () => mine !== turn.current;
    const fail = (kind: OpenProblem["kind"]) => setProblem({ kind, target });
    const loadedPr = () => qc.getQueryData<PrDetail>(["pull", prId]);

    let loaded = await snapshotLoaded(qc, prId);
    if (superseded()) return;
    if (!loaded) return fail("reload_failed");

    let same = false;
    try {
      const view = await api.get<PrBriefView>(`/pulls/${prId}/brief`);
      same = view.snapshot_sha === null || view.snapshot_sha === loadedPr()?.head_sha;
    } catch {
      same = false;
    }
    if (superseded()) return;

    // A generation may have ended during the read and started its own reload.
    loaded = same ? await snapshotLoaded(qc, prId) : await reloadSnapshot(qc, prId);
    if (superseded()) return;
    if (!loaded) return fail("reload_failed");

    // A risk's file has no line. A focus item outside the diff gets the tab's notice.
    if (target.line === null && !loadedPr()?.files.some((f) => f.path === target.file)) {
      return fail("file_not_in_diff");
    }
    navigate(target);
  };

  return { open, cancel, problem };
}
