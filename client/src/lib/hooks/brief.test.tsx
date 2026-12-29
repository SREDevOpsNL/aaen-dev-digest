import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useGenerateBrief, usePrBrief, useSnapshotReload } from "./brief";
import { useIntentRunning, useRecomputePrIntent } from "./intent";
import { usePullDetail } from "./core";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const view = (over: object = {}) => ({
  state: "ready",
  brief: null,
  stale: false,
  stale_reasons: [],
  intent_available: false,
  snapshot_sha: "aaa",
  snapshot_refreshed: false,
  ...over,
});

interface Server {
  generate: () => Response | Promise<Response>;
  detail: () => Response | Promise<Response>;
  brief: () => Response;
  intent: () => Response | Promise<Response>;
}
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const failed = (status: number, details: object) =>
  new Response(JSON.stringify({ error: { code: "provider_error", message: "no", details } }), { status });

function setup(over: Partial<Server> = {}) {
  const server: Server = {
    generate: () => ok(view()),
    detail: () => ok({ id: "p1", head_sha: "aaa", files: [] }),
    brief: () => ok(view()),
    intent: () => ok({}),
    ...over,
  };
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${new URL(input).pathname}`;
    calls.push(call);
    if (call === "POST /pulls/p1/brief") return server.generate();
    if (call === "GET /pulls/p1") return server.detail();
    if (call === "GET /pulls/p1/brief") return server.brief();
    if (call === "POST /pulls/p1/intent/recompute") return server.intent();
    return ok({});
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const hooks = renderHook(
    () => ({
      detail: usePullDetail("p1"),
      brief: usePrBrief("p1"),
      generate: useGenerateBrief("p1"),
      reload: useSnapshotReload("p1"),
      running: useIntentRunning("p1"),
      other: useIntentRunning("p2"),
      recompute: useRecomputePrIntent(),
    }),
    { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> },
  );
  const loaded = () =>
    waitFor(() => expect(hooks.result.current.brief.data && hooks.result.current.detail.data).toBeTruthy());
  return { server, calls, hooks, loaded, qc };
}

const after = (calls: string[]) => calls.slice(calls.indexOf("POST /pulls/p1/brief") + 1);

describe("PR brief hooks", () => {
  it.each([
    ["success", () => ok(view({ snapshot_refreshed: true }))],
    ["failure", () => failed(502, { snapshot_refreshed: true })],
    ["success with another snapshot SHA", () => ok(view({ snapshot_sha: "bbb" }))],
  ])("reloads the detail first and the brief only after it, on %s", async (_name, generate) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let loads = 0;
    const { calls, hooks, loaded } = setup({
      generate,
      detail: async () => {
        if (loads++ > 0) await held;
        return ok({ id: "p1", head_sha: "aaa", files: [] });
      },
    });
    await loaded();
    act(() => hooks.result.current.generate.generate());
    await waitFor(() => expect(hooks.result.current.reload).toBe("loading"));
    await waitFor(() => expect(hooks.result.current.generate.isGenerating).toBe(false));
    expect(after(calls)).toEqual(["GET /pulls/p1"]);

    await act(async () => release());
    await waitFor(() => expect(hooks.result.current.reload).toBe("idle"));
    await waitFor(() => expect(after(calls)).toContain("GET /pulls/p1/brief"));
    expect(after(calls)[0]).toBe("GET /pulls/p1");
  });

  it("leaves the brief shown as stale when the head moves before the detail reload", async () => {
    let moved = false;
    const { hooks, loaded } = setup({
      generate: () => {
        moved = true;
        return ok(view({ snapshot_refreshed: true }));
      },
      brief: () => ok(moved ? view({ stale: true, stale_reasons: ["head_changed"], snapshot_sha: "bbb" }) : view()),
    });
    await loaded();
    act(() => hooks.result.current.generate.generate());
    await waitFor(() => expect(hooks.result.current.brief.data?.stale).toBe(true));
  });

  it("reloads nothing when the snapshot was not replaced", async () => {
    const { calls, hooks, loaded } = setup({ generate: () => failed(502, { snapshot_refreshed: false }) });
    await loaded();
    act(() => hooks.result.current.generate.generate());
    await waitFor(() => expect(hooks.result.current.generate.error).toBeTruthy());
    expect(after(calls)).toEqual([]);
    expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(1);
  });

  it("reports a failed reload", async () => {
    let loads = 0;
    const { hooks, loaded } = setup({
      generate: () => ok(view({ snapshot_refreshed: true })),
      detail: () => (loads++ === 0 ? ok({ id: "p1", head_sha: "aaa", files: [] }) : failed(500, {})),
    });
    await loaded();
    act(() => hooks.result.current.generate.generate());
    await waitFor(() => expect(hooks.result.current.reload).toBe("failed"));
    expect(hooks.result.current.detail.data).toBeTruthy();
  });

  it("clears a failed reload when the detail is loaded by another way, not by cached data", async () => {
    let down = false;
    const { server, hooks, loaded, qc, calls } = setup({
      generate: () => {
        down = true;
        return ok(view({ snapshot_refreshed: true }));
      },
    });
    server.detail = () => (down ? failed(500, {}) : ok({ id: "p1", head_sha: "aaa", files: [] }));
    await loaded();
    act(() => hooks.result.current.generate.generate());
    await waitFor(() => expect(hooks.result.current.reload).toBe("failed"));
    const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

    // Another failed load and a write into the cache bring no newer files.
    await act(() => hooks.result.current.detail.refetch());
    act(() => void qc.setQueryData(["pull", "p1"], hooks.result.current.detail.data));
    await settle();
    expect(hooks.result.current.reload).toBe("failed");

    down = false;
    const reads = () => calls.filter((c) => c === "GET /pulls/p1/brief").length;
    const before = reads();
    await act(() => hooks.result.current.detail.refetch());
    await waitFor(() => expect(hooks.result.current.reload).toBe("idle"));
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  it("counts a paused reload as failed, and clears it once back online", async () => {
    const { calls, hooks, loaded } = setup({
      generate: () => {
        onlineManager.setOnline(false);
        return ok(view({ snapshot_refreshed: true }));
      },
    });
    try {
      await loaded();
      act(() => hooks.result.current.generate.generate());
      await waitFor(() => expect(hooks.result.current.reload).toBe("failed"));
      expect(after(calls)).not.toContain("GET /pulls/p1");

      act(() => onlineManager.setOnline(true));
      await waitFor(() => expect(hooks.result.current.reload).toBe("idle"));
      expect(after(calls)).toContain("GET /pulls/p1");
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it.each([
    ["succeeds", () => ok({})],
    ["fails", () => failed(502, {})],
  ])("signals a running intent request until it %s, then reads the brief again", async (_name, outcome) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const { calls, hooks, loaded } = setup({
      intent: async () => {
        await held;
        return outcome();
      },
    });
    await loaded();
    const reads = () => calls.filter((c) => c === "GET /pulls/p1/brief").length;
    expect(reads()).toBe(1);
    act(() => hooks.result.current.recompute.mutate("p1"));
    await waitFor(() => expect(hooks.result.current.running).toBe(true));
    expect(hooks.result.current.other).toBe(false);
    await act(async () => release());
    await waitFor(() => expect(hooks.result.current.running).toBe(false));
    await waitFor(() => expect(reads()).toBe(2));
  });
});
