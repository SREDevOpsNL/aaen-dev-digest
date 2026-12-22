import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/prReview.json";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn(async () => ({ runs: [{ run_id: "run-1" }] })) }));
vi.mock("../../../../../../../lib/hooks/agents", () => ({
  useAgents: () => ({ data: [{ id: "a1", name: "Performance Reviewer with long name", model: "deepseek/deepseek-v4-flash", enabled: true }] }),
}));
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useRunReview: () => ({ mutateAsync, isPending: false }),
}));

import { RunReviewDropdown } from "./RunReviewDropdown";

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("RunReviewDropdown (smoke)", () => {
  it("renders the trigger label", () => {
    renderWithIntl(<RunReviewDropdown prId="pr1" />);
    expect(screen.getByText("Run Review")).toBeInTheDocument();
  });

  it("keeps a long agent name and model on separate lines and runs that agent", async () => {
    renderWithIntl(<RunReviewDropdown prId="pr1" />);
    fireEvent.click(screen.getByRole("button", { name: "Run Review" }));
    const item = screen.getByRole("menuitem", { name: /Performance Reviewer with long name/ });
    expect(within(item).getByText("Performance Reviewer with long name")).toBeInTheDocument();
    expect(within(item).getByText("deepseek/deepseek-v4-flash")).toBeInTheDocument();
    fireEvent.click(item);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ prId: "pr1", agentId: "a1" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
