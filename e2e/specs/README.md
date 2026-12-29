# e2e/specs — executable flows

This directory is the repository's one **executable** `specs/` directory: a flow
file is both the intent and the test. `run.ts` discovers flows by the `.flow.json`
suffix and runs them in filename order against one shared session, so any
Markdown here — this README included — is ignored by the runner.

Prose specs therefore live here too, next to the flows they describe, the same as
every other module's `specs/`. Put them in `written/` to keep them clearly apart
from the executable files. What belongs in [`../docs/`](../docs/README.md) instead
is how the suite works **today**.

## Flows

| Flow                             | Journey (the flow's own `name`)                                |
| -------------------------------- | ------------------------------------------------------------- |
| `01-app-boot.flow.json`          | App boots and lands on a repo's PR list                        |
| `02-repo-pulls-detail.flow.json` | Open a PR from the list and load its review detail             |
| `03-agents.flow.json`            | Agents list renders the seeded reviewer agents                 |
| `04-pr-findings.flow.json`       | PR detail shows the seeded review run, verdict, and findings   |
| `05-pr-diff.flow.json`           | PR detail Files changed tab renders the seeded diff            |
| `06-onboarding.flow.json`        | Onboarding add-repository screen renders                       |
| `07-settings.flow.json`          | Settings renders the API Keys and Feature Models sections      |
| `07a-findings-preview-scroll.flow.json` | Timeline findings preview stays open while its findings scroll |
| `08-skills.flow.json`            | Skills library and Test Quality Reviewer render from seed      |
| `09-conventions.flow.json`       | Conventions Extractor opens for the seeded repository           |
| `10-pr-intent.flow.json`         | PR detail shows the cached PR intent card                      |
| `11-skills-lab.flow.json`        | Skills Lab navigation, skill cards, preview, Add menu and delete confirmations |
| `12-agent-skills.flow.json`      | Agent Skills tab: link toggles, category labels and drag handles |
| `13-api-contract.flow.json`      | API Contract Reviewer, its seeded skills and the experiment fixture PRs render |
| `14-agent-skill-count.flow.json` | Agent cards show each agent's linked-skill count from the API  |
| `15-project-context.flow.json`   | Project Context lists the clone's documents and attaches one to an agent |
| `16-pr-brief.flow.json`          | PR Brief: the demo brief is read, and a Review focus item opens its exact line |

Flows `01`, `02`, `04`, `05`, `07a`, `09`, `10`, `15` and `16` enter at `{BASE}/` and
follow the home redirect to the **first** repo, so they assume the seeded demo repo
is the only one. [Seed and flows](../docs/seed-and-flows.md) lists what each flow
needs.

The seed has no completed agent run, so flow `07a` stubs, in its own page only, the
two read-only GETs behind the Timeline (`/pulls/:id/runs`, `/pulls/:id/reviews`);
its `description` says why and how.

## Written specs

- [`written/01-pr-findings-ui.md`](written/01-pr-findings-ui.md) — shipped:
  the PR findings journey proved by `04-pr-findings.flow.json`.
- [`written/15-project-context.md`](written/15-project-context.md) — shipped:
  the Project Context journey proved by `15-project-context.flow.json`.

## Adding a written spec

A prose spec goes in `written/NN-journey-name.md` and names the flow file that
proves it:

```markdown
# <Journey>

**Status:** draft | agreed | in progress | shipped

## Journey            <!-- the user path, in order -->
## Seed dependencies  <!-- which seeded rows the flow assumes -->
## Assertions         <!-- the wait --text / wait --url checks that prove it -->
## Flow file          <!-- ../NN-name.flow.json, once it exists -->
```

Once shipped, the flow file is the living spec. Delete the prose or set
`Status: shipped`; **stale specs are worse than missing ones**, because an agent
reads them as current intent.

## Adding a flow

- Keep the numeric prefix; the runner orders by filename.
- Deterministic locators only (`--url`, `--text`, `find role|text|label`). Never
  the AI `chat` command.
- `wait --text` / `wait --url` **are** the assertions — they exit non-zero on
  timeout.
- Target seeded data (`acme/payments-api`, PR #482, the seeded agents), and
  nothing that triggers a model call.
- Prefer read-only. A flow that must write does so only to the disposable
  database and restores what it wrote, as `15` does.
- Verify with `npm run e2e:hermetic`, not against your dev DB.
