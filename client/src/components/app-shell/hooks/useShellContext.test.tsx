import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  usePathname: () => "/agents",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../../../lib/theme", () => ({ useTheme: () => ({ theme: "dark", toggle: vi.fn() }) }));
const active = vi.hoisted(() => ({ repoId: null as string | null }));
vi.mock("../../../lib/repo-context", () => ({
  useActiveRepo: () => ({ repoId: active.repoId, repos: [], activeRepo: null, setRepoId: vi.fn() }),
}));
vi.mock("../../../lib/hooks", () => ({
  usePulls: () => ({ data: undefined }),
  useDeleteRepo: () => ({ mutate: vi.fn() }),
}));

import { Sidebar } from "../../../vendor/ui/shell/Sidebar";
import { useShellContext } from "./useShellContext";

afterEach(() => {
  cleanup();
  active.repoId = null;
});

function ShellSidebar() {
  return <Sidebar ctx={useShellContext({ onOpenCommandPalette: vi.fn() })} />;
}

describe("sidebar Link", () => {
  it("renders nothing for Project Context without a repository, and links otherwise", () => {
    const { result } = renderHook(() => useShellContext({ onOpenCommandPalette: vi.fn() }));
    const Link = result.current.Link!;
    render(
      <>
        <Link href="/repos/_/context">hidden</Link>
        <Link href="/repos/r1/context">context</Link>
        <Link href="/repos/_/pulls">pulls</Link>
      </>,
    );
    expect(screen.queryByText("hidden")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "context" })).toHaveAttribute("href", "/repos/r1/context");
    expect(screen.getByRole("link", { name: "pulls" })).toBeInTheDocument();
  });

  it("shows the sidebar entry only when a repository is in context", () => {
    render(<ShellSidebar />);
    expect(screen.getByText("Pull Requests")).toBeInTheDocument();
    expect(screen.queryByText("Project Context")).not.toBeInTheDocument();
    cleanup();

    active.repoId = "r1";
    render(<ShellSidebar />);
    expect(screen.getByRole("link", { name: /Project Context/ })).toHaveAttribute("href", "/repos/r1/context");
  });
});
