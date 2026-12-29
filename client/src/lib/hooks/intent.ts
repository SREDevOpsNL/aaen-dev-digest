"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { PrIntentView } from "@devdigest/shared";
import { api } from "../api";

const intentKey = (prId: string | null | undefined) => ["pr-intent", prId] as const;
/** Both intent requests share it, so another block can see one running. */
const INTENT_RUN_KEY = ["pr-intent-run"] as const;

/** Cached PR intent and its freshness. Reading never calls a model. */
export function usePrIntent(prId: string | null | undefined) {
  return useQuery({
    queryKey: intentKey(prId),
    queryFn: () => api.get<PrIntentView>(`/pulls/${prId}/intent`),
    enabled: !!prId,
  });
}

/** A brief's "intent is now available" hint depends on the request's outcome. */
function reloadBrief(queryClient: QueryClient, prId: string) {
  void queryClient.invalidateQueries({ queryKey: ["pr-brief", prId] });
}

/** True while an intent request started from this page is running for the PR. */
export function useIntentRunning(prId: string): boolean {
  return useIsMutating({ mutationKey: INTENT_RUN_KEY, predicate: (m) => m.state.variables === prId }) > 0;
}

/** First-open generation: the server derives only when nothing usable is cached. */
export function useEnsurePrIntent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: INTENT_RUN_KEY,
    mutationFn: (prId: string) => api.post<PrIntentView>(`/pulls/${prId}/intent`, {}),
    onSuccess: (view, prId) => queryClient.setQueryData(intentKey(prId), view),
    onSettled: (_view, _err, prId) => reloadBrief(queryClient, prId),
  });
}

/** Explicit Recompute. On failure the server keeps the previous intent and reports `last_error`. */
export function useRecomputePrIntent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: INTENT_RUN_KEY,
    mutationFn: (prId: string) => api.post<PrIntentView>(`/pulls/${prId}/intent/recompute`, {}),
    onSuccess: (view, prId) => queryClient.setQueryData(intentKey(prId), view),
    onSettled: (_view, _err, prId) => reloadBrief(queryClient, prId),
  });
}
