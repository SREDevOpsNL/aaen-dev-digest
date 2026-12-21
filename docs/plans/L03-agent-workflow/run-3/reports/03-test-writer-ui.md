**Tests added**

I added `client/src/app/repos/[repoId]/conventions/_components/ConventionCard/ConventionCard.test.tsx`, with 7 tests. It uses the real next-intl `conventions` messages and `userEvent`. It queries by role and accessible name, and by placeholder for the two edit inputs.
1. **Edit flow:**
   - Edit shows the rule and rationale inputs pre-filled.
   - Save is disabled while the rule is blank.
   - Save sends the rule trimmed and a whitespace-only rationale as `null`.
   - Edit mode closes after Save.
2. **Trimmed rationale:** a non-empty rationale is trimmed before `onSave`. The test appends to the existing text, so it checks only trimming at the ends.
3. **Cancel:** Cancel leaves edit mode, never calls `onSave`, and shows the original rule.
4. **Status toggles:**
   - Pending sends `accepted` on Accept and `rejected` on Reject.
   - An accepted candidate's button reads "Accepted" and sends `pending`.
   - A rejected candidate's button reads "Rejected" and sends `pending`.
5. **`busy` and Delete:** `busy` disables Accept and Reject. Delete calls `onDelete` once.
6. **Evidence:** with `evidenceHref` it renders a link with that href. Without it there is no link, and the text `src/api/users.ts:3` renders instead.
7. **Include checkbox:** it is absent unless `selectable`. Clicking it reports `true` when unselected and `false` when selected.

**Validation** (all from the repository root)
- `pnpm --dir client typecheck`: exit 0, no errors.
- `pnpm --dir client lint`: exit 0, `--max-warnings=0`, no warnings.
- `pnpm --dir client test`: exit 0. 31 test files passed, 125 tests passed, 0 failed, 0 skipped. The two stderr "chart width(0)" warnings come from the existing `smoke.test.tsx` and don't fail anything.

**Defects found**

None. Every behaviour in your list matches the source. Two things I noticed but did not assert as defects:
- `ConventionCard.tsx:62` shows the category badge in edit mode, but the rule text is hidden there. That looks intentional.
- `ConventionCard.tsx:75`: Cancel only sets `editing` to false. The next Edit click resets the inputs from the candidate (`startEdit`), so no edit leaks between sessions. I did not test that.

**Not covered**
- The confidence percentage and `ProgressBar` colour. They are presentational, and `confidenceColor` lives in `helpers`.
- `evidenceLabel` and `githubEvidenceUrl` in `helpers.ts`. They are separate units, and the page test already checks the href.
- The `busy` state while editing. The Accept and Reject buttons are the same code path.
- Re-entering edit after Cancel. `startEdit` resets the inputs, but I did not assert it.
