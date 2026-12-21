import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";
import { ConventionCard, type ConventionCardProps } from "./ConventionCard";

const candidate = (over: Partial<ConventionCandidate> = {}): ConventionCandidate => ({
  id: "c1",
  repo_id: "r1",
  category: "errors",
  rule: "Throw NotFoundError",
  rationale: "Callers rely on it",
  evidence_path: "src/api/users.ts",
  evidence_line: 3,
  evidence_snippet: "throw new NotFoundError();",
  confidence: 0.8,
  status: "pending",
  created_at: null,
  ...over,
});

function setup(props: Partial<ConventionCardProps> = {}) {
  const handlers = { onStatus: vi.fn(), onSave: vi.fn(), onDelete: vi.fn(), onSelect: vi.fn() };
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
      <ConventionCard candidate={candidate()} {...handlers} {...props} />
    </NextIntlClientProvider>,
  );
  return { user: userEvent.setup(), ...handlers };
}

afterEach(cleanup);

describe("ConventionCard", () => {
  it("edits the rule and rationale, trims them, and nulls an empty rationale", async () => {
    const { user, onSave } = setup();
    await user.click(screen.getByRole("button", { name: "Edit rule" }));

    const rule = screen.getByPlaceholderText("Rule");
    const why = screen.getByPlaceholderText("Why it matters");
    expect(rule).toHaveValue("Throw NotFoundError");
    expect(why).toHaveValue("Callers rely on it");

    await user.clear(rule);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    await user.type(rule, "  New rule  ");
    await user.clear(why);
    await user.type(why, "   ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).toHaveBeenCalledWith({ rule: "New rule", rationale: null });
    expect(screen.queryByPlaceholderText("Rule")).not.toBeInTheDocument();
  });

  it("saves a trimmed non-empty rationale", async () => {
    const { user, onSave } = setup();
    await user.click(screen.getByRole("button", { name: "Edit rule" }));
    await user.type(screen.getByPlaceholderText("Why it matters"), "  more ");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ rule: "Throw NotFoundError", rationale: "Callers rely on it  more" });
  });

  it("cancel leaves edit mode without saving", async () => {
    const { user, onSave } = setup();
    await user.click(screen.getByRole("button", { name: "Edit rule" }));
    await user.type(screen.getByPlaceholderText("Rule"), " changed");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Throw NotFoundError")).toBeInTheDocument();
  });

  it("toggles status: pending to accepted/rejected, and back to pending", async () => {
    const pending = setup();
    await pending.user.click(screen.getByRole("button", { name: "Accept" }));
    await pending.user.click(screen.getByRole("button", { name: "Reject" }));
    expect(pending.onStatus.mock.calls).toEqual([["accepted"], ["rejected"]]);
    cleanup();

    const accepted = setup({ candidate: candidate({ status: "accepted" }) });
    await accepted.user.click(screen.getByRole("button", { name: "Accepted" }));
    expect(accepted.onStatus).toHaveBeenCalledWith("pending");
    cleanup();

    const rejected = setup({ candidate: candidate({ status: "rejected" }) });
    await rejected.user.click(screen.getByRole("button", { name: "Rejected" }));
    expect(rejected.onStatus).toHaveBeenCalledWith("pending");
  });

  it("disables accept and reject while busy, and delete calls onDelete", async () => {
    const { user, onDelete } = setup({ busy: true });
    expect(screen.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Delete candidate" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("renders evidence as a link only when evidenceHref is given", () => {
    setup({ evidenceHref: "https://github.com/acme/x/blob/main/src/api/users.ts#L3" });
    expect(screen.getByRole("link", { name: /src\/api\/users\.ts:3/ })).toHaveAttribute(
      "href",
      "https://github.com/acme/x/blob/main/src/api/users.ts#L3",
    );
    cleanup();

    setup();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("src/api/users.ts:3")).toBeInTheDocument();
  });

  it("shows the include checkbox only when selectable and reports the new value", async () => {
    const hidden = setup();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    cleanup();
    expect(hidden.onSelect).not.toHaveBeenCalled();

    const { user, onSelect } = setup({ selectable: true, selected: false });
    const box = screen.getByRole("checkbox", { name: "Include" });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(onSelect).toHaveBeenCalledWith(true);
    cleanup();

    const on = setup({ selectable: true, selected: true });
    await on.user.click(screen.getByRole("checkbox", { name: "Include" }));
    expect(on.onSelect).toHaveBeenCalledWith(false);
  });
});
