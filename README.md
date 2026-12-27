<h1><img src="docs/assets/draftloop-hero.svg" alt="Redakloop: job-specific CVs grounded in your own evidence. One AI drafts, another critiques, you decide."></h1>

[![CI](https://github.com/akoita/draft-loop/actions/workflows/ci.yml/badge.svg)](https://github.com/akoita/draft-loop/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-24.22.1-339933?logo=node.js&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-10.18.3-F69220?logo=pnpm&logoColor=white)
![Docker](https://img.shields.io/badge/self--hosted-Docker-2496ED?logo=docker&logoColor=white)
![Anthropic](https://img.shields.io/badge/provider-Anthropic-D97757)
![OpenAI](https://img.shields.io/badge/provider-OpenAI-412991)

Redakloop turns candidate-owned sources into a job-specific CV with grounded
evidence, independent AI critique, and final human control.

It is designed for candidates who want useful drafting assistance without giving
up traceability or control of their source material. Claims remain connected to
candidate-provided evidence, provider and model identities are visible, and the
candidate decides what to approve and export.

> **Current maturity:** Redakloop is an alpha. Its capabilities are integrated
> and deterministically validated, but private quality checks show drafts that
> still cover fewer job requirements than a manually tailored CV, and no
> representative consented outcome has been recorded. The
> [roadmap and current status](docs/roadmap.md) record the evidence and
> remaining gaps. This project is not production-ready.

## Ways to run Redakloop

| Way to run                                       | Status           | What it is                                                                                                                                                                                       |
| ------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Self-hosted server](#quick-install-with-docker) | Recommended      | The web screen, API, worker and database on your own machine with Docker. Your files stay on your disk.                                                                                          |
| [Desktop app](#desktop-app)                      | Alpha (v0.12.0)  | Redakloop's desktop version beside the web screen, for your self-hosted server and the invite-only hosted service. |
| [CLI](#developer-quick-start)                    | Source only      | Reviewing agents' work notes on your server, and counting a repository's facts. |
| Hosted service                                   | Invite-only beta | The same server in the EU with sign-in and consent ([architecture](docs/architecture/hosted-service.md)). It opens by invitation, with a waitlist.                                               |

The self-hosted and hosted servers run the same packages and the same author–critic loop, and differ only at their adapters; see the [architecture overview](docs/architecture/overview.md#ways-to-run).

[![Ways to run Redakloop: on your machine, the self-hosted server (web screen and API, worker, page fetcher, Postgres and files on disk), the Electron desktop client over the server's web screen, and the source-only CLI, a client of your server; only approved context crosses to the model routes, Claude as author and OpenAI or another Claude model as critic, or a local model; the hosted service, an invite-only beta, runs the same server images in the EU.](docs/assets/ways-to-run.svg)](https://raw.githubusercontent.com/akoita/draft-loop/main/docs/assets/ways-to-run.svg)

## How Redakloop works

Redakloop keeps the job description and career evidence in your own store, then
applies an evidence-grounded
[evaluator–optimizer workflow](https://github.com/anthropics/claude-cookbooks/blob/main/patterns/agents/evaluator_optimizer.ipynb):
an author generates, an independent critic evaluates against a rubric, and
accepted feedback drives bounded revision. The default cross-company pairing is
Anthropic as author and OpenAI as critic; Anthropic-only pairs use a different
Claude model as critic. [ADR 0003](docs/adr/0003-evidence-grounded-evaluator-optimizer.md)
records Redakloop's adaptation and controls.

[![How Redakloop works: sources and job requirements pass a visible transmission approval, a grounded Anthropic author and an independent OpenAI critic iterate in bounded rounds, and the candidate reviews every claim before export, on their own server or the hosted service in the EU.](docs/assets/how-draftloop-works.svg)](https://raw.githubusercontent.com/akoita/draft-loop/main/docs/assets/how-draftloop-works.svg)

### The harness around the models

A model only writes text. The harness is the code around it, and Redakloop's is
its own, without an agent framework. It decides what each model reads, checks
every answer against your evidence, and keeps the run within its limits.

[![Redakloop's harness: a step picks the context, prices the call, calls the model, checks the answer and saves the result; a rejected answer goes back with its reasons. Around every step sit the independent critic, the run's limits, retries and resume, your approval, and traces and tests.](docs/assets/harness.svg)](https://raw.githubusercontent.com/akoita/draft-loop/main/docs/assets/harness.svg)

- **Every answer is checked.** Code compares figures, dates and names with your
  evidence, and a refused answer goes back to the model with the reasons.
- **Every call has a price limit.** A call that could pass the run's cost limit
  is never sent.
- **Every step is saved.** A run resumes from its last saved step after a crash
  or a provider's usage limit.
- **Every loop ends.** Rounds, cost and time are bounded, and the last decision
  is yours.

[The harness](docs/architecture/harness.md) explains each part, where its code
is, and the [writing loop](docs/architecture/writing-loop.md), a newer way to
write the CV that is switched off by default.

The loop is an assistant, not an authority. Redakloop does not independently
verify a career, contact past employers, replace interviews, or turn a
candidate's source material into permission to invent facts.

**Languages.** The screens are in English, and in French as a beta. Documents
are written in English or French, with German, Spanish, Italian, Dutch and
Portuguese as previews. See [Languages](docs/reference/languages.md).

## Quick install with Docker

The self-hosted server needs only Docker with the Compose plugin: no clone, no
Node and no build. Its images are published on GitHub Container Registry with
each `server-v*` release on the [releases page](https://github.com/akoita/draft-loop/releases).

On Linux or macOS, download the install script and install the newest
release:

```sh
curl -fsSL -o /tmp/draft-loop-server https://raw.githubusercontent.com/akoita/draft-loop/main/deploy/local/bin/draft-loop-server
bash /tmp/draft-loop-server install
```

The script looks up the newest `server-v*` release itself. To pin one, name its
version without the `server-v` prefix, such as `install 0.19.0`.

Then add your keys and start the stack:

1. Put each provider key in its own file in `~/draft-loop-server/keys/`:
   `anthropic_api_key`, and `openai_api_key` for the default OpenAI critic. A
   local model such as Ollama can replace either; see
   [Local models](docs/operations/self-hosted.md#local-models).
2. Run `~/draft-loop-server/bin/draft-loop-server up`. The first start pulls
   the images, creates a random owner token and database passwords, and
   prints what to do next.
3. Open <http://127.0.0.1:8080> and sign in with the token that
   `~/draft-loop-server/bin/draft-loop-server token` prints.

On Windows, download `draft-loop-server.ps1` from the same
[`deploy/local/bin`](deploy/local/bin) folder and run
`.\draft-loop-server.ps1 install` in PowerShell; the other commands are the
same. The [self-hosted server](docs/operations/self-hosted.md) guide covers
settings, upgrades, backup and restore, and privacy.

With an account at redakloop.com, connect Claude Code with one line, then sign
in from `/mcp`:

```text
/plugin install redakloop-hosted --marketplace akoita/draft-loop
```

Codex takes `codex mcp add redakloop --url https://mcp.redakloop.com/mcp`,
then `codex mcp login redakloop`. ChatGPT and the Claude app add Redakloop by
its address; [Connect Redakloop to your assistant](docs/reference/connect-an-assistant.md)
gives every step.

On the self-hosted server, your agent, such as Claude Code or Codex, can work with Redakloop through
the `redakloop-mcp` MCP server. It lists your job applications, adds a job
you pasted and follows a CV run; approvals stay with you.

Your agent also keeps your work journal: the features you shipped, and the
work that never became a pull request, such as a slow query you traced, a
load balancer timeout you explained or a sign-in setup you got working. Each
note says what the work came to and how it was checked, and waits for your
review before it becomes CV evidence. Say "journal this" at any time, or let
the plugin's hook ask after long work that ends with "it works". In Claude Code, install the plugin from this repository:

```text
/plugin marketplace add akoita/draft-loop
/plugin install redakloop@redakloop
```

On Claude Code 2.1.275 or later, one line does both:
`/plugin install redakloop --marketplace akoita/draft-loop`. The
[agent channel](docs/reference/agent-channel.md) covers the token, Codex and
other agents.

## Desktop app

The desktop app is a first-class Redakloop client beside the web screen: an
Electron app over a Redakloop server's own web screen, pointed at your
self-hosted server or at the invite-only hosted service. It ships from v0.9.0
([ADR 0011, D9](docs/adr/0011-client-server-version.md#d9-clients)) and needs a
server at 0.14.0 or later to remember your sign-in.

The v0.8 alpha with its own local engine is retired: its code left the
repository after v0.9.0, and its workspaces can no longer be imported into a
server. An installed copy keeps its files on disk.

### Installing

Download the [newest desktop release for your platform](https://github.com/akoita/draft-loop/releases)
and its `SHA256SUMS` file. Releases from v0.9.0 hold the desktop client; the
v0.8 alpha releases hold the old app with its own engine. Packages are
platform-specific ZIP archives, including Windows x64. Compare the ZIP's digest
with its line in `SHA256SUMS`:

```sh
# Linux
sha256sum "./<downloaded-archive>.zip"

# macOS
shasum -a 256 "./<downloaded-archive>.zip"
```

On Windows, run `(Get-FileHash .\your-download.zip -Algorithm SHA256).Hash` in
PowerShell. Extract the ZIP and launch the executable from the extracted
folder. The packages are not signed and do not update themselves; the client
says when a newer version is on the releases page.

On first launch the client asks which server to open: redakloop.com, this
computer's self-hosted server (`http://127.0.0.1:8080`), or another one by its
`https` address. On redakloop.com, sign-in opens in your browser. The client
never starts a server itself: for your own, run `draft-loop-server up` first. It needs its server to work; there is no offline
drafting. See [the desktop client](docs/reference/cli-and-desktop.md#desktop-client)
for what it stores on your computer.

## Developer quick start

Redakloop has no npm package: from a clone, use Node.js **24.22.1** and pnpm
**10.18.3**:

```sh
pnpm install --frozen-lockfile
```

The source-only CLI and the desktop client run from the clone. The desktop
client opens your self-hosted server:

```sh
pnpm --filter @draft-loop/cli start --help
pnpm --filter @draft-loop/desktop-client start
```

The CLI reviews agents' work notes on your server and counts a repository's
facts; see the [CLI and desktop reference](docs/reference/cli-and-desktop.md).

To write a CV from your files in a terminal, offline and free, run the CV test
runner:

```sh
pnpm cv:test --out ../cv-try --job job.md --sources career.md --fixture
```

Its [guide](docs/evaluation/cv-test.md) covers fixtures and paid runs. Keep real
candidate material out of the repository.

The server has two Compose stacks in a clone:

- `pnpm server:up` and `pnpm server:test` run the development stack, with a
  Cloud Storage emulator, Keycloak and no provider calls; see the
  [local server stack](docs/operations/local-server-stack.md), which also
  walks through the web screen and the sign-in mode.
- `pnpm self-hosted:up` builds and starts the self-hosted stack from source,
  and `pnpm self-hosted:test` checks it the way a person installs it.

Both stacks run the server as Bun executables compiled ahead of time, with
Node as the fallback (`DRAFT_LOOP_RUNTIME=node`); see
[server runtimes](CONTRIBUTING.md#server-runtimes).

For the normal quality gate, run:

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm validate
```

## Technology and architecture

| Area            | Technology or boundary                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| Runtime         | TypeScript, Node.js 24.22.1, pnpm 10.18.3                                                                    |
| User interfaces | React 19 and Vite screens shared by the web and the desktop; Electron 44; Commander CLI                      |
| Product core    | Framework-free domain contracts, Zod schemas, orchestrator ports                                             |
| Server          | Fastify API typed by Zod, a worker on a pg-boss run queue, a separate page fetcher                           |
| Providers       | Explicit Anthropic and OpenAI SDK adapters; OpenAI-compatible local models on the server                     |
| Data and output | Postgres with pgvector on the server; SQLite via Drizzle ORM on the desktop; Markdown, PDF, and DOCX exports |
| Packaging       | Server images on GitHub Container Registry with Docker Compose; desktop ZIP archives                         |
| Quality         | Biome, ESLint, Markdownlint, Vitest, GitHub Actions                                                          |

The [architecture overview](docs/architecture/overview.md) is the entry point:
it maps the ways to run, the components and a run's path in diagrams, then
links the detailed views of the
[harness](docs/architecture/harness.md),
[hosted service](docs/architecture/hosted-service.md),
[storage and tenancy](docs/architecture/storage-and-tenancy.md),
[candidate evidence](docs/architecture/candidate-evidence.md),
[drafting and review](docs/architecture/drafting-and-review.md), and
[runtime and trust](docs/architecture/runtime-and-trust.md).

Career evidence lives in a portable Candidate Knowledge Base (CKB): versioned
source files with a lexical index, and optional local semantic retrieval.
Runs read only the source versions a workspace selects; see
[Candidate evidence](docs/architecture/candidate-evidence.md).

## Trust boundary

- On your machine (self-hosted server or desktop), career evidence, run
  history, and exports stay on your disk. A provider receives only context
  covered by an explicit approval, and the workspace shows the provider, model,
  transmission scope, and retention choice. A local model keeps everything on
  the machine.
- Independent review is a product constraint: the author and the critic are
  different models, by default from different companies, and their identities
  and versions are recorded with each run.
- Model presets range from economy (Claude Haiku 5.5 with GPT-6 Luna) to
  standard (Claude Opus 5.5 with GPT-6.1 Sol), plus Anthropic-only pairs with
  a different Claude critic and opt-in development authors. The economy and
  development pairs are for testing only. Their CV quality is
  unvalidated; see [model profiles](docs/reference/cli-and-desktop.md#model-profiles)
  and the [model strategy](docs/roadmap.md#model-strategy).
- The hosted service is designed to store material only with recorded
  consent, in the EU with per-tenant encryption, and to send providers only
  approved material under zero-retention terms
  ([ADR 0011](docs/adr/0011-client-server-version.md)). It is open as an
  invite-only beta.
- Redakloop prepares artifacts. It does not submit applications, publish
  documents, send messages, or perform uncontrolled web research on a user's
  behalf.

## Documentation

- [Documentation map](docs/README.md) · [Roadmap and current status](docs/roadmap.md) · [Release history](https://github.com/akoita/draft-loop/releases)
- [Architecture overview](docs/architecture/overview.md) · [The harness](docs/architecture/harness.md) · [Candidate evidence](docs/architecture/candidate-evidence.md) · [Drafting and review](docs/architecture/drafting-and-review.md)
- [Runtime and trust](docs/architecture/runtime-and-trust.md) · [Hosted service](docs/architecture/hosted-service.md) · [Storage and tenancy](docs/architecture/storage-and-tenancy.md) · [Architecture decision records](docs/adr/) · [CLI and desktop operations reference](docs/reference/cli-and-desktop.md) · [Languages](docs/reference/languages.md)
- [Privacy and evaluation](docs/security/privacy-and-evaluation.md) · [Threat model](docs/security/threat-model.md) · [Server threat model](docs/security/server-threat-model.md)
- [Self-hosted server](docs/operations/self-hosted.md) · [Local server stack](docs/operations/local-server-stack.md) · [Client-server version (ADR 0011)](docs/adr/0011-client-server-version.md) · [Client-server delivery plan](docs/architecture/client-server-delivery-plan.md)
- [Contributing](CONTRIBUTING.md) · [Releasing](docs/operations/releasing.md)

Human approval is mandatory before an artifact is exported. Redakloop can help
prepare a CV, but the candidate remains responsible for factual review, final
approval, and every action beyond it.

## Credits

The interface, the brand and the public pages were designed with the help of
two Google Labs tools, among others:
[Stitch](https://stitch.withgoogle.com/) for screen layouts and
[Pomelli](https://labs.google.com/pomelli/) for the brand identity and the
images on the [About page](https://redakloop.com/about/).
