# Working instructions

## Roadmap alignment

Before proposing or implementing roadmap-stage work, read `docs/roadmap.md`,
align the work with its current stage, and update the roadmap when scope or
priorities change.

## MVP execution mode

Redakloop is a small side-project MVP. Use Maestro for routine feature and
bug-fix work with one verified Luna implementation worker. Do not add a scout
or separate review worker unless a specific unresolved question blocks
implementation. The Sol root owns requirements, one consolidated diff review,
and publication.

Use one issue, one implementation task, and one PR. During implementation,
inspect only the files needed for the issue, run focused checks, and perform
the full repository gate once before opening the PR. Do not add standalone
architecture, generalized framework, documentation, or tracker work unless it
directly blocks the MVP outcome.

## Sprint execution budget

Broad outcome issues are rollups, not executable sprint work. Before coding,
an admitted execution issue must have one observable outcome, one primary
architecture boundary, one focused test surface, and a credible one-PR exit.
If it combines concerns such as migration, lifecycle, runtime integration, UI,
and representative evaluation, create ordered child issues first.

Routine MVP work uses one verified Luna implementation worker and no separate
scout or reviewer unless a specific unresolved question blocks implementation.
Keep Sol coordination to requirements, one consolidated review of the
completed diff, and publication. Fail closed before implementation if the
worker route cannot be verified. Do not continuously poll hosted checks.

An execution issue has a 20-minute active implementation-and-review budget,
excluding time spent waiting for local tests or hosted CI. At the limit, stop
and split remaining work into a new bounded issue before continuing. Never
silently turn one issue into a multi-hour task. Preserve quality by reducing
scope, not by skipping required checks or merging incomplete work.

## Hotspot containment

The architecture hotspot check freezes growth in the existing monolithic
domain, schema, storage, knowledge-base, and local-runtime files. New feature
logic and focused tests belong in feature-specific modules; hotspot files may
contain only compatibility exports or thin wiring that does not increase their
line-count baseline. Whenever an extraction reduces a hotspot, lower its
recorded limit in the same change so the reduction cannot regress.

## Engineering guides

[`docs/engineering/`](docs/engineering/README.md) shows how to make the common
changes. Read the matching guide before you start, and add a guide when a PR
repeats a pattern that none covers.

| Guide                                                     | Use it when you                                  |
| --------------------------------------------------------- | ------------------------------------------------ |
| [Change checklist](docs/engineering/change-checklist.md)  | Finish any change and fill in the PR template    |
| [Add an API route](docs/engineering/api-route.md)         | Expose a capability to the web and to agents     |
| [Add a shared screen](docs/engineering/shared-screen.md)  | Add or change a screen the web and desktop share |
| [Change the database schema](docs/engineering/database-schema.md) | Add a Postgres migration |
| [Add a model-calling feature](docs/engineering/model-call.md) | Call a metered model from a new feature |
| [Preview a feature](docs/engineering/feature-preview.md) | Show a new feature to some organisations first |

For browser UI work in `packages/ui` or `apps/web` (components, overlays,
layout, animation, forms, media controls, performance, accessibility), read
`.agents/skills/building-draftloop-web-ui/SKILL.md` before writing code and
look up the matching guides.

## Documentation synchronization

- Keep code synchronized with `README.md`, architecture documents and diagrams,
  examples, CLI help, and roadmap references.
- Update affected documentation in the same PR, or state why no update is needed.
- Summarize and link to the canonical source instead of copying implementation
  history across documents.
- A change that adds, changes, exposes, hides or removes a capability updates
  its row in `docs/features/README.md` and its feature page in the same PR. A
  new MCP tool is named in its row's Agent access cell. `pnpm lint:docs` checks
  the catalog.

<!-- agent-toolkit:writing-policy -->

## Writing documentation

Write each document for one named reader and one task. Hold it to three tests:

- **Useful:** lead with the answer, result or command. Every section helps the
  reader decide, do or verify something. Cut history, narration and what the
  code already says.
- **Concise:** one point per paragraph, at most four sentences, sentences under
  about 25 words, plain words. Use a list or table for parallel items, and
  restructure prose blocks longer than about 120 words. Source line wrapping is
  not paragraph structure.
- **Complete:** give what the reader needs to finish without asking:
  prerequisites, copy-paste-safe commands, the expected result, and what to do
  when it fails. Link to the canonical source instead of copying it.

Describe the system by concept, not as a changelog, and draw a Mermaid diagram
for each flow, state machine or component map. Split a section past about 150
lines and a page past about 4,000 words. State what is true now, label
proposals and plans, and delete stale content in the same change. When the
tests pull apart, completeness wins in procedures and concision wins in
overviews.

The full guide is the agent-toolkit `document-software` skill
(`references/writing.md`). This section is installed by its
`scripts/install_policy.py`; edit the skill, not this copy.

<!-- /agent-toolkit:writing-policy -->

## Architecture boundaries

- `packages/domain` owns framework-free product concepts and workflow states.
- `packages/schemas` owns Zod schemas for persisted and exchanged data.
- `packages/orchestrator` coordinates the author–critic loop through ports; it
  must not contain provider-specific SDK calls.
- `packages/providers` owns model-provider adapters and explicit provider
  identity. The default author/critic pair must be Anthropic and OpenAI.
- `packages/ingestion`, `validation`, `artifacts`, `rendering`,
  `storage`, and `evaluations` each own the narrow concern named by the
  package. Keep dependencies flowing toward domain contracts.
- `packages/storage-postgres` implements the storage ports on Postgres for the
  hosted service. The desktop and the CLI never depend on it. Its `./embedded`
  entry opens the same storage in-process for tests and `pnpm cv:test`; a
  service never imports it.
- `packages/storage-gcs` implements the blob storage port on Cloud Storage for
  the hosted service. The desktop and the CLI never depend on it.
- `packages/model-gateway` owns the server's model routes: Claude on Vertex AI
  in an EU location with its pricing and route identity, the opt-in direct
  Claude API fallback, OpenAI's EU endpoint for the critic, the self-hosted
  `direct` routes, and provider keys from Secret Manager or local secret files.
  The desktop and the CLI never depend on it.
- `packages/run-queue` owns the hosted service's durable run queue on
  Postgres (pg-boss): job payloads carry ids only, never candidate material.
  The desktop and the CLI never depend on it.
- `packages/embeddings` owns local text-embedding and cross-encoder runtimes
  and their pinned model manifests behind provider-independent ports. It does
  not download models or persist vectors.
- `packages/mail` owns the hosted service's transactional email port, its Brevo
  adapter and the sender settings, shared by the API and the worker. It holds
  no templates of its own and no Secret Manager code. The desktop and the CLI
  never depend on it.
- `packages/user-guide` owns the user guide's text in each language, its word
  search and its Markdown form. It has no dependencies, so the browser, the API
  and the MCP server read the same guide.
- `packages/support` owns the support assistant: its answering loop over a
  model port, its read tools over account ports, its limits and its golden set.
  It holds no provider SDK, storage or HTTP code; the API wires it.
- `packages/ui` owns the screens the desktop and the web share and the
  capability port they reach their host through. It runs in a browser: it
  never imports Electron, Node built-ins, provider SDKs or server packages.
- `packages/client-core` owns the client logic the web and the phone app
  share: the typed API client and its generated types, sign-in sessions,
  refusal texts, the feedback context, the applications list's view models
  and the screens' translation catalogs. It never imports React, the DOM, Node
  built-ins or server packages, so a phone host can load it.
- `packages/review-state` projects a run into the shared screens' review state
  on the server side, for the hosted API. It fills
  `packages/ui`'s view models but never goes into a browser bundle.
- `apps/cli` holds the few terminal commands for a self-hosted server's owner:
  the work journal and counting a repository's facts. It opens no storage and
  calls no model.
- `apps/api` is the hosted service's HTTP adapter over the same application
  contracts: Fastify routes typed by Zod schemas, with no domain logic. The
  desktop and the CLI never depend on it.
- `apps/worker` executes queued runs through the same application contracts,
  resuming each run from its last saved step. It holds no domain logic, and
  the desktop and the CLI never depend on it.
- `apps/page-fetcher` is the hosted service's only runtime that reaches
  public web servers: it makes one hop of the fetch of an approved job page, or
  of a public repository the person chose, for the API and the worker. It holds
  no database, secret or candidate material. It depends only on
  `packages/ingestion`, and the desktop and the CLI never depend on it.
- `apps/web` is the hosted service's browser screen over the HTTP API, typed
  from the API's OpenAPI document. It holds no domain logic and never imports
  `apps/api` or server packages; the API serves its built files.
- `apps/mcp` is the agent channel's MCP server (ADR 0011, D17), over stdio or
  HTTP: an HTTP client of the API that depends only on `packages/schemas`. It
  holds no domain logic, and the desktop and the CLI never depend on it.
- `apps/mobile` is the phone client for Android and iOS (Expo): an HTTP
  client of the API over `packages/client-core` and `packages/schemas`. It is
  its own pnpm project with its own lockfile, outside the main workspace. It
  holds no domain logic and never imports engine, storage, provider or server
  packages; the desktop and the CLI never depend on it.
- `apps/desktop-client` is the desktop client (ADR 0011, D9): an Electron
  shell over a Redakloop server's own web screen. It holds no domain logic and
  never depends on engine, storage, provider or server packages.

## Commands and quality gates

Use Node 24.22.1 and pnpm 10.18.3. From the repository root:

```text
pnpm install --frozen-lockfile
pnpm format
pnpm lint
pnpm typecheck
pnpm test
pnpm validate
```

Before sharing a change, formatting, linting, typechecking, and tests must pass.
Keep tests close to the package boundary they protect.

## Change delivery

Every change reaches `main` through a pull request. Work on a branch and never
fast-forward, rebase, or push directly to `main`. An agent may merge through the
PR only when the user explicitly asks and all required checks pass. A green
local gate is a precondition for opening the PR, not a substitute for review or
for the checks that run on it.

In Claude Code, open a pull request with its `/ship` command by default. Run
it once the change is committed on its branch and the local gate passes. `/ship`
pushes the branch, opens the PR, reviews it, and works on review feedback,
failing checks and conflicts. Three rules still apply on top of it:

- **PR body:** fill in the PR template, and keep any attribution lines your
  session requires at the top. Edit the body after `/ship` opens the PR if
  they are missing.
- **Merge:** `/ship` does not merge. Merge under the merge rule above.
- **Long runs:** full test suites and long builds still run as the PR's
  GitHub checks, not locally.

Codex and other agents without `/ship` push the branch and open the PR
themselves under the same rules. So does Claude Code when its plan does not
offer `/ship`.

Resolve conflicts on the branch rather than on `main`, and say in the PR body
which side of any conflict was taken and why.

A milestone's ordered issues ship as one GitHub native stack: one PR per
issue, each based on the previous issue's branch, with the first PR based on
`main`. Merging the top PR merges every layer in order, one squash commit each.
A fix to a lower layer needs the layers above it rebased before the stack can
merge.

## Release guardrail

Before initiating any release action locally, including dispatching the
`Release` GitHub workflow, run `pnpm release:preflight` from the exact revision
being released and require it to pass. Do not bypass this command or substitute
an older result. The command runs deterministic validation first, then packages
the desktop client and runs its packaged acceptance; the client calls no
provider (ADR 0011, D9). It must never run in CI/CD, and provider credentials or subscription
sessions must never be added to hosted automation. The one exception is the
client-server live evaluation (ADR 0011, D16): a manually triggered job in a
separate cloud evaluation project, on synthetic data only, never in GitHub
Actions.

A server release (a `server-v*` tag, ADR 0011, D2) is not a desktop release.
Tag it only on a commit whose CI gate passed; its deploy runs the synthetic
smoke on staging, and production receives only an image that passed there.

## Data, privacy, and model rules

- Local-first version: keep candidate material and run history local by
  default. Do not upload or retain source material at a provider without an
  explicit user-controlled policy.
- Client-server version (ADR 0011): store candidate material only with
  recorded consent, keep it in the EU with per-tenant encryption, enforce
  sensitivity tiers on the server, and send providers only the bounded,
  approved material under zero-retention terms.
- Preserve source references for substantive claims, expose provider and model
  identities, and never invent achievements, dates, employers, or metrics.
- Provider diversity is a product constraint: Anthropic and OpenAI are the
  default cross-company pair. Warn when author and critic use the same company,
  and record model versions in run history.
- Do not expose or request hidden chain-of-thought. Store concise structured
  decisions, critique findings, evidence links, and user-visible rationale.

## External side effects

The application may prepare artifacts but must not submit jobs, send messages,
publish documents, modify external repositories, or call uncontrolled web
research without explicit user action and a visible approval boundary.
