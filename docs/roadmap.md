# Product vision and roadmap

**Status:** Living document<br>
**Last reviewed:** 2026-12-21<br>
**Current stage:** First invites, with new scope frozen until CV quality parity

This page says where Redakloop is going and what is being built now. It is for
anyone deciding what to work on next. Finished stages, their evidence and the
older change log are in the [roadmap history](roadmap-history.md).

- **Now** is the current commitment.
- **Next** is planned work that may change after discovery or pilot evidence.
- **Later** is directional.

The [status model](#status-model) describes evidence for a product outcome, not
lines of code or package capabilities.

## Contents

- [Vision](#vision)
- [Product principles](#product-principles)
- [Status model](#status-model)
- [Current direction](#current-direction)
- [Current state](#current-state)
- [Reference workflow and parity target](#reference-workflow-and-parity-target)
- [Candidate knowledge-base model](#candidate-knowledge-base-model)
- [Roadmap](#roadmap)
- [Explicitly deferred](#explicitly-deferred)
- [Success measures](#success-measures)
- [Stage evidence](#stage-evidence)
- [Review cadence and change log](#review-cadence-and-change-log)

## How sprints are planned

GitHub milestones are dependency-closed delivery sprints. Every open
prerequisite of a sprint issue belongs to the same milestone and comes before
the work it enables; completed prerequisites stay in their historical
milestones.

- **Rollups are not sprint work.** A broad outcome issue may stay open as a
  rollup for a milestone exit, but it is never implemented until ordered child
  issues exist.
- **One issue, one PR.** Each execution issue targets one observable outcome,
  one primary architecture boundary and one focused test surface.
- **A 20-minute budget.** Active implementation and review is limited to 20
  minutes, excluding test and CI waits. Reaching the limit means another
  split, never silent continuation. Quality gates stay the same.

Issue count is not a capacity measure.

## Vision

Redakloop helps a candidate produce a job-specific CV that is relevant,
source-traceable, and genuinely theirs. Independent author and critic agents
can propose and challenge changes, but the candidate controls source material,
provider exposure, factual claims, and final approval.

The initial product is a local-first desktop workspace for one CV and one job
application. Expansion to other artifacts follows only after this workflow
demonstrates better quality or lower effort on real, consented cases.

The reference workflow combines approved opportunity material with a persistent
local career corpus. An Anthropic author produces a complete draft, an
independent OpenAI critic challenges it, the author adjudicates findings, and
the candidate approves a professional export. Roles remain configurable, but
the default pair is cross-company and provider/model identities are recorded.

### Model strategy

Model choice balances capability, cost, and the amount of configuration the
project can maintain. The current scope is three Anthropic authors and three OpenAI
critics: Claude Haiku 5.5, Claude Sonnet 5.5, Claude Opus 5.5, GPT-6 Luna,
GPT-6.1 Terra, and GPT-6.1 Sol, plus opt-in Google authors (Gemini Helium, Gemini 4 Carbon, and Gemini 4 Argon) and opt-in development authors (GLM-5.3 Flash, Gemini 3.8 Flash, Mistral 5 Flash, and Mistral 5 Nano). Representative
CV quality has not been validated for these choices.

The current curated choices use three tiers:

| Tier         | Pair                              | Purpose                                      |
| ------------ | --------------------------------- | -------------------------------------------- |
| **Economy**  | Claude Haiku 5.5 + GPT-6 Luna     | Testing and development only (#4117)         |
| **Balanced** | Claude Sonnet 5.5 + GPT-6.1 Terra | Middle-cost configuration                    |
| **Standard** | Claude Opus 5.5 + GPT-6.1 Sol     | Opt-in configuration for more demanding work |

Claude Sonnet 5.6, Claude Opus 5.6 and GPT-6.2 Sol are custom choices at the
prices of the versions before them. They replace a tier's default only after a
measured comparison. The hosted service does not offer Claude Opus 5.6, because
Anthropic keeps what is sent to it for 30 days.

These are configuration choices, not validated CV-quality rankings. A planned
[model pair benchmark](#later--model-pair-benchmark) will measure the pairs on
the same cases and choose each tier's default from the result. Premium
choices are deferred. Older exact profile versions remain available for
compatibility with existing selections and saved runs. The Sonnet 5.5 profile,
the economy author before Haiku 5.5, is reused as the Balanced author. GPT-6.1
Terra is the Balanced reviewer at half of GPT-6.1 Sol's price (#1887). Each
role's reasoning level can be raised or lowered within the levels its model
allows, and runs record the level they used (milestone 57).

The economy pair is for testing: the hosted service leaves it out of its presets
and defaults. A person can still pick those models as a custom pair, with a
warning, and a test environment turns the preset back on.

Validation has two levels, and each claim applies only to the models that
produced it:

- **Use case validation.** The economy pair shows that a use case works end
  to end: draft, critique, human review, revision, and export. Attempts are
  cheap, so workflow defects surface before costlier models are used.
- **Quality validation.** Only the standard frontier pair can support claims
  about the quality of the CV, the result a candidate pays for.

The evaluation proceeds **step by step**:

1. Make the basic scenario work end to end on the economy pair.
2. Validate quality on the standard pair (Opus 5.5 and GPT-6.1 Sol).
3. Reconsider premium choices only after the current curated choices are validated.

Two opt-in Anthropic-only presets keep runs possible without an OpenAI budget:
`balanced-anthropic` (Sonnet 5.5 author, Opus 5.5 critic) and
`standard-anthropic` (Opus 5.5 author, Sonnet 5.5 critic). A different Claude
model reviews, so the lineages differ, but the critic shares the author's
company. The owner chose them on 2026-10-30 for the F–I re-score. On
2026-11-04 the owner confirmed that the OpenAI critic stays the default, so
these presets remain opt-in.

Anthropic and OpenAI stay the first and default providers. Other providers,
including local models, are integrated only after the main CV use cases work
with the reference pair.

**The immediate priority is unchanged:** a first working version on one
reference Anthropic author and OpenAI critic pair.

An opt-in provider adapter supports DeepInfra's GLM-5.3-Flash for development
experiments. This exception does not change the default Anthropic/OpenAI pair
or imply representative-CV quality validation.

An opt-in adapter also supports Gemini 3.8 Flash (3.7 remains accepted for resume) through Google's Gemini API
for development ([#813](https://github.com/akoita/draft-loop/issues/813)).
The opt-in `development-gemini` preset pairs it with the GPT-6 Luna critic in
the CLI and desktop. Default pairs and representative quality claims are
unchanged. Free-tier Gemini API terms may allow Google to use submitted content,
so candidate material needs a paid-tier key.

The same adapter serves Gemini Helium, Gemini 4 Carbon, and Gemini 4 Argon as opt-in authors
([#2703](https://github.com/akoita/draft-loop/issues/2703)). The `balanced-google`
preset pairs Helium with GPT-6.1 Terra, and `standard-google` pairs Carbon with
GPT-6.1 Sol; Argon is selectable by profile only. They run in the CLI. The
server route through Vertex AI in the EU is blocked on Google's regional
availability
([#2704](https://github.com/akoita/draft-loop/issues/2704)).

The opt-in `development-mistral` and `development-mistral-nano` presets pair
Mistral 5 Flash and Mistral 5 Nano (both in public preview) with the GPT-6 Luna
critic. Mistral says that
[free-mode API content may be used for training](https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models),
that pay-as-you-go customers can
[opt out of training](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training),
and that
[Zero Data Retention](https://help.mistral.ai/en/articles/347612-can-i-activate-zero-data-retention-zdr)
is available only on pay-as-you-go for stateless calls such as chat completions,
by request and at Mistral's discretion. Use a pay-as-you-go key and review these
terms before sending candidate material.

Current cost-reporting work preserves validated OpenAI cached-input,
cache-write, and reasoning-output counts in adapter results. Estimates use
explicitly supplied rates and remain unknown when usage or an applicable rate
is missing or malformed; they are not persisted billing records.

The reusable corpus is a Candidate Knowledge Base (CKB). A candidate normally
maintains one default CKB, with additional isolated CKBs available when
separation is intentional. Selection for an application must be explicit.

## Product principles

- Sources before eloquence: substantive claims remain traceable to
  candidate-owned material.
- Agents advise; people decide: export requires a visible approval boundary.
- Local by default: provider transmission is explicit and scoped.
- Independent review: provider and model identities are visible, with
  cross-company diversity as the default.
- Explicit model choice: economy and standard presets expose four current
  Anthropic/OpenAI models. Preset labels do not establish CV quality; default
  promotion requires an explicit decision and preserves existing workspaces.
- Validation names its models: every quality claim records the exact model
  profile, provider, model ID, prompt version, and runtime controls, and
  applies only to that profile.
- Durable candidate memory: reusable material is separate from an opportunity
  and selected explicitly for each application.
- Measured expansion: retrieval, providers, and workflows must improve a
  defined outcome rather than only add capability.

Candidate-source traceability is not independent factual verification. A
candidate's private CV, profile, or project description is legitimate source
material even when no public proof exists. Redakloop surfaces contradictions
and model-added facts; it does not conduct background checks, contact
employers, or replace references, interviews, or technical evaluation.

## Status model

| Level       | Meaning                                                                                                        | Required evidence                                |
| ----------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Designed    | Outcome, boundaries, and acceptance criteria are documented.                                                   | Roadmap scope plus relevant architecture or ADR  |
| Implemented | Capability exists behind package contracts with focused automated checks.                                      | Code and deterministic tests                     |
| Integrated  | Capability is connected through the intended CLI or desktop workflow.                                          | End-to-end or packaged workflow evidence         |
| Validated   | Outcome is demonstrated under representative conditions, using real or safely sanitized inputs where required. | Recorded acceptance results and product measures |
| Released    | Versioned artifact is published with manifests, checksums, platform results, and limitations.                  | Linked release evidence                          |

Implementation is not validation. Synthetic fixtures and benchmarks do not by
themselves prove a real-user outcome, and a release does not become Validated
unless its exit criterion was demonstrated.

## Current direction

Decided on 2026-12-21 (Linear ABO-118). Next review by 2027-03-31 (ABO-144).

- **Send the first invites now.** The invite path is ready: invite-only
  sign-up, the waitlist from sign-in (#3931, #3932) and Google sign-in
  (#3920). The owner's go on #2456 is the only remaining gate.
- **Freeze new scope until CV quality parity (#1309).** Until the gate
  passes, sprints admit only the work listed below.
- **Keep hosting on Google Cloud.** The trial credit is replaced by a paid
  account with a budget alert. The change is tracked in the private
  infrastructure repository.

```mermaid
flowchart LR
  invites["First invites<br/>(#2456)"] --> testers["Testers draft<br/>and send CVs"]
  parity["CV quality parity<br/>(#1309, milestones 117-118)"] --> unfreeze{"Parity met?"}
  unfreeze -->|yes| scope["New scope may be<br/>admitted again"]
  testers --> read{"60 days after<br/>first invites"}
  read -->|"3 or more testers<br/>sent a CV"| keep["Keep the<br/>hosted service"]
  read -->|"fewer than 3"| freeze["Freeze the hosted service,<br/>keep self-hosting"]
```

**What a sprint may admit during the freeze:**

| Admitted | Not admitted |
| --- | --- |
| CV quality: [milestone 117](https://github.com/akoita/draft-loop/milestone/117) and [milestone 118](https://github.com/akoita/draft-loop/milestone/118) | A new artifact type or feature area: job suggestions and job board, more [Prepare an application](#next--prepare-an-application) work, new phone app screens, coach and HR |
| Fixes for what testers hit, and tester feedback | Model pair benchmark runs and other paid evaluations not tied to #1309 |
| Running cost, security, privacy and incident fixes | |

**Goals and threshold:**

| Goal | Measure | Target | By |
| --- | --- | --- | --- |
| CV quality parity | References passing the [parity gate](#reference-workflow-and-parity-target) | 3 of 4 | 2027-01-31 |
| Testers get value | First invited testers who export a CV and send it | 5 of the first 10 | 2027-03-31 |
| Freeze threshold | Testers who send a CV, read 60 days after the first invites | Fewer than 3 freezes the hosted service | First invites + 60 days |

Freezing the hosted service keeps the self-hosted version and the agent
connector. Business goals and their reasoning are kept in the owner's private
plan, not in this repository.

## Current state

The [feature catalog](features/README.md) lists every capability with its
status, where it runs and what an agent can reach. CV quality is not
validated yet (#1309), so the CV drafting row stays `partial` until the stage
gate passes.

The release checkpoints of the local-first stages, including the v0.7 alpha
history, are in the [roadmap history](roadmap-history.md#current-state-checkpoints).
Stable boundaries are in [the architecture](architecture/overview.md), and
[ADR 0007](adr/0007-portable-candidate-knowledge-store.md) is the canonical CKB
contract. The [privacy and evaluation policy](security/privacy-and-evaluation.md)
the [threat model](security/threat-model.md) and the
[server threat model](security/server-threat-model.md) remain authoritative for
their concerns.

## Reference workflow and parity target

The private parity baseline is the proven manual workflow using approved
opportunity URLs and instructions together with a persistent local career
corpus. For each application, the candidate selects the CKBs the agents may
use; retrieval recalls relevant facts and source excerpts; the workflow
produces a complete factual CV, checks requirements, adjudicates edits, and
creates a professional export after human approval.

Repository fixtures, reports, and stage evidence must be sanitized. They must
not contain personal CV content, real names, contact details, real employers,
or private opportunity URLs or instructions.

The [manual author–critic refinement reference](../packages/evaluations/fixtures/manual-author-critic/README.md)
illustrates sourced claims, evidence-backed reconciliation, and visible gaps;
it is fictional reference data, not a provider run or parity result.

## Candidate knowledge-base model

A CKB is durable candidate memory, not a per-application upload bucket. It may
contain CVs, experience notes, certification references, project descriptions,
authored work, and candidate-maintained fact documents. Combining CKBs always
requires explicit selection.

The portable component gives each source a stable CKB-scoped identity and
ordered immutable versions. Versions retain checksum, media type, size,
timestamp, and lineage; source labels and exact local origins remain sensitive.
Approved files are captured only after extraction and stable-file checks, and
raw bytes are stored under opaque ID-derived names. Approved URLs use the
bounded HTTPS boundary and retain exact fetched bytes plus local per-version
provenance. Explicit refresh, append, rebind, retirement, inventory, and
directory operations never imply background monitoring or provider exposure.

Directory intake is bounded and deterministic. A complete import records a
sensitive local root binding and immutable hashes of normalized relative
membership; observation, existing-member refresh, missing-member
retirement, root rebind, one-source member move, and complete explicit
missing-member reconciliation each have bounded contracts. These are
component/application-contract capabilities. They do not automatically infer
renames, retire sources, or authorize cleanup. The exact constraints and
privacy invariants live in [ADR 0007][adr-0007].

RAG for an application is scoped to the CKB and source versions recorded by
that application. [ADR 0008](adr/0008-ckb-scoped-lexical-retrieval.md) defines
the local lexical baseline: each CKB owns a replaceable exact-version FTS index,
the application queries only the selected source versions, and the workspace
retains immutable content-free retrieval traces. Missing, stale, fallback, and
empty-query outcomes remain visible rather than becoming silent zero-context
runs. Vector or hybrid retrieval requires measured gains in
relevant-achievement recall and citation accuracy without more unsupported
claims. [ADR 0009](adr/0009-local-semantic-retrieval.md) selects the local
model and runtime for that work. Remote embeddings or vector storage require a separate architecture
and privacy decision. User-approved research remains distinct from candidate
evidence and cannot create experience, contact employers, or submit
applications.

## Roadmap

```mermaid
flowchart LR
  done["Done<br/>25 stages, v0.6 to the<br/>simple guided workflow"] --> now["Now<br/>First invites,<br/>CV quality parity"]
  now --> next["Next<br/>Client-server version<br/>(ADR 0011)"]
  next --> later["Later<br/>Production-ready beta,<br/>controlled expansion"]
```

| Horizon | Stage                                                                                                           | Outcome                                                                                                                                    | Remaining gate                                                                                                                                                                                                                                                                                       |
| ------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Now     | CV quality parity ([milestone](https://github.com/akoita/draft-loop/milestone/31))                              | Make Redakloop's CVs as good as the manual Claude/Codex loop before production (#1309)                                                     | On 3 of 4 private references: requirement coverage at least the manual CV's, recall at least 85%, no leaks, a sendable DOCX, and 3 or fewer edits before sending (#1302–#1307, #1108, #1112, #1113), with a two-page layout as dense as a hand-made CV (#1327) and rendering templates (#1328–#1331) |
| Now     | [Test version](#now--test-version) ([milestones 103–118](https://github.com/akoita/draft-loop/milestones)) | Open the hosted service as an invite-only test version and learn from the first testers | The owner sends the first invites (#2456); milestones 117 and 118 carry CV quality during the [scope freeze](#current-direction) |
| Next    | [Client-server version](#next--client-server-version) ([ADR 0011, accepted](adr/0011-client-server-version.md)) | A professional, hosted version with traceability, reusing the local-first packages, while the local-first version keeps evolving beside it | A hosted parity run matches the local result under the [hosted parity rules](evaluation/hosted-parity.md) (#1358); the owner decisions phase 2 needs are recorded (#1357); deferred local-first issues are reassessed for either version                                                             |
| Next    | [Manual parity: review and export](#next--manual-parity-review-and-export)                                      | Review and export at parity with the manual loop                                                                                           | See the section below                                                                                                                                                                                                                                                                                |
| Next    | [Prepare an application](#next--prepare-an-application)                                                         | Cover letters you keep, then interview preparation in Redakloop and in your agent                                                          | Milestone 91, then the agent read tools and answer practice                                                                                                                                                                                                                                          |
| Later   | [Model pair benchmark](#later--model-pair-benchmark)                                                            | Choose each tier's default writer and critic pair from measured results                                                                    | Paid runs wait for the owner's go; see the section below (#3943)                                                                                                                                                                                                                                     |
| Later   | [Faster server cold starts](#later--faster-server-cold-starts) | Shorter cold starts for the scale-to-zero services: Node bundles, then a Bun AOT pilot | Spike result (#3958) decides each service; see the section below (#3955) |
| Later   | Production-ready beta                                                                                           | Distribute a safe, dependable desktop application                                                                                          | Signed installers, safe migrations, recovery, accessibility, and platform evidence                                                                                                                                                                                                                   |
| Later   | Controlled expansion                                                                                            | Extend a proven workflow without weakening trust boundaries                                                                                | Core CV evidence plus separate integration, privacy, and threat decisions                                                                                                                                                                                                                            |
| Later   | [Job suggestions and job board](#later--job-suggestions-and-job-board)                                          | Suggest fitting jobs from each user's evidence, then let employers post jobs                                                               | Starts after the first production version; see the section below                                                                                                                                                                                                                                     |
| Later   | [Public career page](#later--public-career-page)                                                                | Turn the career profile into one short page a person can publish with a link                                                               | Planned; starts after the CV quality gate (#1309)                                                                                                                                                                                                                                                    |

**Now: evidence so far.** Planned 2026-10-15 (#1309); the run comparison is done
(#1276); the [v0.8.0-alpha.5 checkpoint](releases/stage-evidence-v0.8.0-alpha.5.md)
was released 2026-10-31 with the exit not met. The target date is now
2027-01-31, and milestone 117 is the current route to it
([rollup #3481](https://github.com/akoita/draft-loop/issues/3481)).

### Completed stages

Each stage's full scope, evidence and decision are in the
[roadmap history](roadmap-history.md#stages).

| Stage                                                                                                             | Result                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Integration hardening and outcome validation ([v0.6.0](https://github.com/akoita/draft-loop/releases/tag/v0.6.0)) | Released                                                                                                                                                    |
| Evidence-backed CV drafting (v0.7 program)                                                                        | [Released alpha.5 checkpoint](releases/stage-evidence-v0.7.0-alpha.5.md)                                                                                    |
| Usable CV MVP ([v0.8.0-alpha.1](https://github.com/akoita/draft-loop/releases/tag/v0.8.0-alpha.1))                | [Released alpha](releases/stage-evidence-v0.8.0-alpha.1.md)                                                                                                 |
| Workflow parity and release ([milestone v0.9.0](https://github.com/akoita/draft-loop/milestone/4))                | [Ended indeterminate and unreleased](evaluation/consented-pilot-v0.9.md)                                                                                    |
| Retrieval and provider quality ([milestone](https://github.com/akoita/draft-loop/milestone/6))                    | [Completed with deterministic and packaged evidence](evaluation/retrieval-provider-quality.md)                                                              |
| Broader real-application pilot ([milestone](https://github.com/akoita/draft-loop/milestone/7))                    | [Ended early                                                                                                                                                |
| Author-draft acceptance reliability                                                                               | [Provider-free exit met](evaluation/author-draft-acceptance-reliability.md): unchanged replay improved from 2/6 to 3/6 accepted and bounded retry succeeded |
| Representative author-draft revalidation ([milestone](https://github.com/akoita/draft-loop/milestone/9))          | [Ended indeterminate](evaluation/representative-author-draft-revalidation.md)                                                                               |
| Author route readiness ([milestone](https://github.com/akoita/draft-loop/milestone/10))                           | Exit met: synthetic preflight `available`                                                                                                                   |
| Author-draft revalidation retry ([milestone](https://github.com/akoita/draft-loop/milestone/11))                  | [Failed](evaluation/representative-author-draft-revalidation.md#retry-observation): both validated drafts were rejected                                     |
| Author correction reliability ([milestone](https://github.com/akoita/draft-loop/milestone/12))                    | [Exit met on replay](evaluation/author-correction-reliability.md#stage-decision): both wrongly rejected supported cases accepted                            |
| Live author revalidation ([milestone](https://github.com/akoita/draft-loop/milestone/13))                         | [Failed](evaluation/live-author-revalidation.md): three drafts rejected, captures analysed content-free                                                     |
| Structural claim coverage ([milestone](https://github.com/akoita/draft-loop/milestone/14))                        | [Exit not met](evaluation/structural-claim-coverage.md): capture issues 37 → 28 against a target of 18                                                      |
| Structured-block author guidance ([milestone](https://github.com/akoita/draft-loop/milestone/15))                 | [Guidance not effective](evaluation/structured-block-author-guidance.md): v3 drafts averaged 15.3 capture issues against 9.3 under v1                       |
| Reference model pair ([milestone](https://github.com/akoita/draft-loop/milestone/16))                             | [Candidate-accepted bounded normal observation](evaluation/author-model-revalidation.md#bounded-normal-reference-observation-601)                           |
| Software-engineering generalization ([milestone](https://github.com/akoita/draft-loop/milestone/18))              | Closed with indeterminate live observation                                                                                                                  |
| Model profiles and tiers ([milestone](https://github.com/akoita/draft-loop/milestone/17))                         | [Released v0.8.0-alpha.2 evidence](releases/stage-evidence-v0.8.0-alpha.2.md)                                                                               |
| Manual parity: inputs ([milestone](https://github.com/akoita/draft-loop/milestone/22))                            | Closed 2026-10-15                                                                                                                                           |
| Local semantic retrieval ([milestone](https://github.com/akoita/draft-loop/milestone/23))                         | [Completed](evaluation/semantic-retrieval-comparison.md): 30/30 issues closed                                                                               |
| Inputs and setup clarity ([milestone](https://github.com/akoita/draft-loop/milestone/24))                         | Completed in code: 21/21 issues closed                                                                                                                      |
| Development model providers ([milestone](https://github.com/akoita/draft-loop/milestone/25))                      | Completed in code: 11/11 issues closed                                                                                                                      |
| Any-format career intake ([milestone](https://github.com/akoita/draft-loop/milestone/26))                         | Completed: 51/51 issues closed                                                                                                                              |
| Candidate home and applications ([milestone](https://github.com/akoita/draft-loop/milestone/28))                  | Completed in code: 29/29 issues closed                                                                                                                      |
| Tailored, sendable CVs ([milestone](https://github.com/akoita/draft-loop/milestone/30))                           | [Completed](evaluation/manual-parity.md#observation-reference-e-2026-10-14-1172): 29/29 issues closed                                                       |
| Simple guided workflow ([milestone](https://github.com/akoita/draft-loop/milestone/29))                           | [Exit met in a fixture walk](evaluation/first-run-journey.md) on 2026-10-15                                                                                 |

### Now — Test version

The hosted service opens as an invite-only test version (#2456). CV quality
(#1309) gates claims about quality, not the test version. Server releases are
at milestone 117 (`server-release.json`).

- **Ready for invites.** Milestones 103, 104, 110 and 111 are done. Milestone
  112 is done apart from two stretch issues (#3261, #3268).
- **Built beside it.** Milestones 109 and 113 to 116 added code projects as
  evidence, the phone app foundation, reviews from an assistant, export of
  findings and drafts, and journal entries without a PR.
- **Now.** First invites, and CV quality in milestones 117 and 118. No invites
  are out yet as of 2026-12-21.
- **After the first invites.** Milestones 105 to 107 stay planned, limited by
  the [scope freeze](#current-direction).

```mermaid
flowchart LR
  ready["103, 104, 110, 111, 112<br/>Ready for testers"] --> gate{"Owner's go:<br/>first invites"}
  gate --> m105["105 Learn from<br/>the first testers"]
  m117["117 Keep every strength<br/>the evidence supports"] --> m118["118 Every run ending<br/>has a way on"]
  m118 --> parity{"CV quality parity<br/>(#1309)"}
  m105 --> m106["106 See and measure<br/>every run"]
  m106 --> m107["107 Ready to charge"]
```

| Milestone                                                                                             | Tier           | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [103](https://github.com/akoita/draft-loop/milestone/103) Production ready for testers                | Before invites | A fictional tester signs up on the public host, verifies their email, drafts, exports and erases (#2457); in-app feedback (#2828); migrations stay compatible with the previous release (#2831)                                                                                                                                                                                                                                                                                                                                                              |
| [104](https://github.com/akoita/draft-loop/milestone/104) Safe to open the test version               | Before invites | Legal pages (#2462), an operator screen for invites and feedback (#2829) with feedback triage (#2875, #2877), a security review (#2934–#2936), advisory acceptance (#2833), every model call costed (#2806, #2815), the Keycloak upgrade (#2892), a phone-width audit (#2937), and day-one fixes (#2816, #2857, #2864, #2908)                                                                                                                                                                                                                                |
| [110](https://github.com/akoita/draft-loop/milestone/110) Run it as if real users were here           | Before invites | Production hardening: one request id end to end (#3110), the operator's run trace view (#3111), every model call registered with its limit, cost cap and kill switch (#3112), critic fallback (#2835), audit lines and security follow-ups (#2952–#2958), an eval suite and a quality gate on prompt changes (#1107, #2836), SLOs, rollback and incident drills (private repository). Beside it: run limits before Start (#2974), job intake (#3113, #3114), interview guide fixes (#2849, #2850, #2722) and suggested profile updates phase 1 (#3066–#3072) |
| [111](https://github.com/akoita/draft-loop/milestone/111) Good drafts for any job, testers heard      | Before invites | Drafts for roles outside software (#3087–#3091), a clearer feedback dialog and replies to tester notes (#2876, #2878), a content-free usage funnel and member outcomes in the digest (#2834, #3245), end-to-end traces up to prod (#3238), Vertex location check and refusal fallback (#3121, #3120); below the cut line the eval suite and prompt regression gate (#1105, #1107, #2836)                                                                                                                                                                     |
| [112](https://github.com/akoita/draft-loop/milestone/112) Write your own cover letter, steady service | Before invites | A writing kit, the person's own letter beside it, Check my letter and an annotated draft, in the app and through MCP (#3278–#3282); the candidate's name filled and a plain-words summary (#3296, #3160); a regression gate on prompt changes (#2836), compressed API responses (#3258) and a runtime switch for the refusal fallback (#3275); keep instructions written for AI tools in job ads out of drafts (rollup #3333, #3334–#3338); stretch: tester notes in the app (#3261), SDK spans (#3268)                                                      |
| [109](https://github.com/akoita/draft-loop/milestone/109) Show your code projects as evidence         | Beside 104     | An agent summarises a code repository into a project card the candidate approves, and the CV cites it in a Projects section (#2894–#2897)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| [113](https://github.com/akoita/draft-loop/milestone/113) Your applications on your phone            | Built beside   | A shared client package, the Expo app, sign-in and a read-only applications list on Android; one issue left (#3360)                                                                                                                                                                                                                                                                                                                                                                                         |
| [114](https://github.com/akoita/draft-loop/milestone/114) Review and decide from your assistant       | Built beside   | A connected assistant reads a run's review, decides findings, edits the draft and asks for a revision (part of #1403)                                                                                                                                                                                                                                                                                                                                                                                        |
| [115](https://github.com/akoita/draft-loop/milestone/115) Export findings and drafts for analysis     | Built beside   | Download a run's findings report and any draft version, in the app and from agents                                                                                                                                                                                                                                                                                                                                                                                                                           |
| [116](https://github.com/akoita/draft-loop/milestone/116) Journal the work that never became a PR     | Built beside   | Agents journal work fixed, diagnosed, set up or decided without a pull request, with proof, for review                                                                                                                                                                                                                                                                                                                                                                                                       |
| [117](https://github.com/akoita/draft-loop/milestone/117) Keep every strength the evidence supports   | Now            | CV runs read the whole job, keep a record of what the evidence supports, choose what the CV must keep before writing, and prove the draft kept it ([rollup #3481](https://github.com/akoita/draft-loop/issues/3481)); #3478 left. Career facts read from the person's public repositories (rollup #4199), off by default                                                                                                                                                                                                                                                                         |
| [118](https://github.com/akoita/draft-loop/milestone/118) Every run ending has a way on               | Now            | Every resting state of a CV run offers one main action and priced choices, so no ending leaves the person without a way to an approvable CV (rollup #3681)                                                                                                                                                                                                                                                                                                                                                  |
| [105](https://github.com/akoita/draft-loop/milestone/105) Learn from the first testers                | After launch   | A content-free usage funnel (#2834), the user guide (#2827), fixes from feedback                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| [106](https://github.com/akoita/draft-loop/milestone/106) See and measure every run                   | After launch   | Local trace export and critic evaluation (#1104–#1106); span storage, the eval suite and the regression check moved to 110                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| [107](https://github.com/akoita/draft-loop/milestone/107) Ready to charge                             | After launch   | Claude on Vertex AI in the EU (#1564), pricing page and credit packs live (#2681–#2683, #2763)                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Rollup [#3086](https://github.com/akoita/draft-loop/issues/3086) More professions                     | After launch   | Drafting tuned and measured beyond software roles: non-tech evaluation cases first, then section names, acronym grounding, neutral instructions and examples (#3087–#3091)                                                                                                                                                                                                                                                                                                                                                                                   |

Domain, sign-in, mail, alerts, backups and rollback for the test version are
tracked in the private infrastructure repository.

### Next — Client-server version

The client-server version is a hosted, professional Redakloop that reuses the
local-first packages ([ADR 0011](adr/0011-client-server-version.md)). The
architecture was accepted on 2026-10-17, with region `europe-west1` and the
cost per run recorded (#1357). Phase 0 (#1347) merged the same day.

**Where it stands:**

- **Releases** go to staging, then to production, which runs as an
  invite-only beta with a waitlist.
- **Cost:** hosted parity runs matched on quality and failed on cost. With the
  prompt cache working, two rounds cost US$3.64 (#1357); a complete run on the
  cost fixes is still to measure (#1597).
- **Quality:** the check of 2026-10-29 (#1307) scored four new private
  references. The default Balanced draft is not sendable and the Standard
  draft is close, so a quality sprint followed (see
  [manual parity](evaluation/manual-parity.md)).
- **Sign-in:** staging and production run in sign-in mode on a self-hosted
  Keycloak, where consent and entitlements are enforced.
- **Coach and HR use** (#3040, under #1360): several candidates per account
  already work, with assignment, a consent ledger, export and erasure per
  candidate. Before a coach stores real candidates' material, the rollup's P0
  issues come first (#3041–#3045): the processing agreement, an invite screen,
  candidate confirmation, attestation wording and content-free operator
  tooling.
- **Suggested profile updates** (#3065, under #2248): corrections and new
  facts surfaced by runs, reviews and agents become suggestions the person
  accepts or rejects, never silent changes. Phase 1 (#3066–#3072) needs no
  paid run; phase 2 (#3073–#3076) adds unconfirmed facts, settled wordings,
  extraction and coach confirmation.
- **Proven CV writing rules** (#3157, under #2248): rules candidates keep
  asking for become checks and per-candidate settings, not a free-text memory
  file. In order: a correction-only mode for the candidate's own text, a
  certification check, a plain-words summary, wider writing tells, exceptions
  for one application, rule provenance and MCP access (#3158–#3164, with
  settled wordings #3074).
- **Later phases** are rollups (#1360–#1361). The deferred local-first issues
  were reassessed on 2026-11-05: done or superseded ones are closed, and the
  rest are unscheduled backlog.

#### Phase 1: the hosted engine (#1358)

| Sprint                                                  | Delivered                                                      | Merged     |
| ------------------------------------------------------- | -------------------------------------------------------------- | ---------- |
| 1a                                                      | Postgres storage                                               | 2026-10-17 |
| [1b](https://github.com/akoita/draft-loop/milestone/35) | Cloud Storage blobs and the local stack                        | 2026-10-21 |
| [1c](https://github.com/akoita/draft-loop/milestone/36) | The API and the worker                                         | 2026-10-21 |
| [1d](https://github.com/akoita/draft-loop/milestone/37) | The model gateway                                              | 2026-10-22 |
| [1e](https://github.com/akoita/draft-loop/milestone/38) | API setup and source intake                                    | 2026-10-22 |
| [1f](https://github.com/akoita/draft-loop/milestone/39) | Review, approval and export through the API                    | 2026-10-22 |
| [1g](https://github.com/akoita/draft-loop/milestone/40) | Cloud deployment; `server-v0.1.0` on staging 2026-10-23        | 2026-10-22 |
| [1h](https://github.com/akoita/draft-loop/milestone/41) | The web review screen                                          | 2026-10-23 |
| [1i](https://github.com/akoita/draft-loop/milestone/42) | Parity readiness; hosted parity runs 2026-10-23 and 2026-10-24 | 2026-10-23 |

#### Phase 2: a service people can use (#1359)

| Sprint                                                              | Delivered                                                                                                                                                                                                                                                                                            | Shipped             |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| [1j](https://github.com/akoita/draft-loop/milestone/43) (2a)        | Sign-in and tenancy                                                                                                                                                                                                                                                                                  | 2026-10-24          |
| [1k](https://github.com/akoita/draft-loop/milestone/44) (2b)        | Candidate records and consent                                                                                                                                                                                                                                                                        | 2026-10-24          |
| [1l](https://github.com/akoita/draft-loop/milestone/45) (2c)        | Export as a [record archive](reference/record-archive.md) and deletion, with backups ageing out within 35 days                                                                                                                                                                                       | 2026-10-24          |
| [1m](https://github.com/akoita/draft-loop/milestone/46) (2d)        | The safety stack: injection screening of job posts and uploads with quarantine, a red-team [flow test](security/threat-model.md#hosted-service-prompt-injection-through-job-posts-and-uploads) (#1666) and hardening of 1j–1l; model screening on staging and production still open                  | 2026-10-24          |
| [1n](https://github.com/akoita/draft-loop/milestone/47) (2e)        | Entitlements and credits: plan catalog v1, a credit ledger, run caps, operator routes and a members' balance view, proven by a two-organisation flow test (#1694). Billing, the pricing page and self-serve plan changes come after the validation tests, and prices wait for the cost check (#1597) | 2026-10-24          |
| [1o](https://github.com/akoita/draft-loop/milestone/48)             | The desktop's shared screens on the web (ADR 0011, D9): Home, New application, career evidence and start                                                                                                                                                                                             | 2026-10-25          |
| [1p](https://github.com/akoita/draft-loop/milestone/49)             | The career profile, the shared review, approval, browser export, run details and comparison; a fictional browser walk passed, `server-v0.4.0`                                                                                                                                                        | 2026-10-25          |
| [1q](https://github.com/akoita/draft-loop/milestone/50)             | Hosted run recovery after a failed live run: rejected-output diagnostics, worker retries, no dead retry button, spent credit named; the live run on `server-v0.4.1` passed through an approved DOCX (#1725)                                                                                          | 2026-10-25          |
| [1r](https://github.com/akoita/draft-loop/milestone/51)             | Staging clean-up and web polish: the operator wipe, named knowledge bases, findings in plain words, final checks before approval; `server-v0.4.2`, staging wiped 2026-10-26                                                                                                                          | 2026-10-25          |
| [1s](https://github.com/akoita/draft-loop/milestone/52)             | Fixes from the owner's staging walk: first-run setup on the web, readable export names, the preset in the start dialog, word-match gaps as warnings until confirmed, the template's look in the built-in PDF                                                                                         | 2026-10-26          |
| [1t](https://github.com/akoita/draft-loop/milestone/53)             | Coverage judged on hosted runs, a job by file or approved page address, the review at wide and phone widths; `server-v0.5.0`                                                                                                                                                                         | 2026-10-26          |
| [1u](https://github.com/akoita/draft-loop/milestone/54)             | Job pages through a separate page fetcher, refused exports that say why, Carlito in PDFs, the review at phone width, relevance over the reviewed brief; `server-v0.6.2`                                                                                                                              | 2026-10-27          |
| [1v](https://github.com/akoita/draft-loop/milestone/55)             | Draft quality: `cli-author-v15`, warnings for repeated facts, a missing header, an unlabelled Skills line and lost coverage, grouped "Not ready" reasons; `server-v0.7.0`                                                                                                                            | 2026-10-28          |
| [1w](https://github.com/akoita/draft-loop/milestone/56)             | Fixes from the 0.7.0 re-walk: `cli-author-v16`, emphasis advice no longer confirms a gap, known gaps in one step, semicolon and placeholder warnings; `server-v0.8.0` and `server-v0.8.1`                                                                                                            | 2026-10-28          |
| [1x](https://github.com/akoita/draft-loop/milestone/58)             | Review edits reach the export as a new, re-checked version on every client; header placeholders block approval; settled gaps satisfy approval; reasoning levels per role; `server-v0.9.0` to `server-v0.9.6`                                                                                         | 2026-10-28          |
| [1y](https://github.com/akoita/draft-loop/milestone/59)             | One web flow: the interim tabs removed, storage permission, screening and private-section rules on Career evidence, consent and credit cost in the start dialog; `server-v0.10.0` (#1939)                                                                                                            | 2026-10-29          |
| [1z](https://github.com/akoita/draft-loop/milestone/60)             | The server on your own machine: local secret files, direct and local model routes, blobs on disk, the self-hosted Compose stack and [guide](operations/self-hosted.md); `server-v0.11.0`, validated on the owner's machine                                                                           | 2026-10-29          |
| [Quality](https://github.com/akoita/draft-loop/milestone/61)        | A 64,000-token Opus cap, billed failed calls in a run's cost, autopilot on hosted runs, a coverage judge that credits shown behaviour, `cli-author-v17`, the run's writing policy on the web                                                                                                         | Admitted 2026-10-29 |
| [Local install](https://github.com/akoita/draft-loop/milestone/62)  | Server images on GHCR, the `draft-loop-server` install, upgrade, backup and restore script, a CI job over that stack; the Keycloak sign-in profile deferred                                                                                                                                          | 2026-11-03          |
| [Desktop import](https://github.com/akoita/draft-loop/milestone/63) | `draft-loop server import` sends a career evidence backup and desktop applications with their history to a server (#2056, #2067–#2069); removed 2026-12-27 (#3180)                                                                                                                                                               | 2026-11-03          |

#### Agent channel and the desktop client

- **Agent channel (D17, #1403).** An MCP channel, local first. The work journal
  sprint (#2018, #2019–#2025) added `record_work`, which files notes from the
  candidate's coding agent into a pending inbox for approval, with
  `redakloop-mcp init` for Claude Code and Codex and the
  [agent channel](reference/agent-channel.md) reference. Built 2026-11-03.
  Assistant directories as a first channel (#2646–#2650, #2653): the remote
  MCP server, OAuth sign-in and a spend limit per assistant are built, and the
  [listing material and ChatGPT package](operations/directory-listing.md) are
  ready for a private test against the deployed MCP server. Each public
  submission needs the owner's go.
- **Desktop client (D9, amended 2026-11-03).** The desktop is a first-class
  client of the server beside the web, built in its
  [milestone](https://github.com/akoita/draft-loop/milestone/65) (#2089–#2094)
  and shipped in v0.9.0; the newest release is
  [v0.10.0](releases/stage-evidence-v0.10.0.md). The v0.8 local engine was retired on 2026-11-04
  ([milestone 67](https://github.com/akoita/draft-loop/milestone/67),
  #2117–#2119).
- **Phone app ([milestone 113](https://github.com/akoita/draft-loop/milestone/113),
  #3356–#3360).** A client of the server for Android and iOS beside the web
  and the desktop. The first sprint shares the web's client logic through
  `packages/client-core`, adds the app, its sign-in and a read-only
  applications list. Planned 2026-12-01; not started.
- **Release sprint** ([milestone 66](https://github.com/akoita/draft-loop/milestone/66),
  #2103–#2105, admitted 2026-11-03) ships both: next steps printed by
  `draft-loop-server up`, the work journal in the record archive and the notes
  for `server-v0.14.0`. It was released on 2026-11-04 as `server-v0.14.0` on
  staging and the desktop client [v0.9.0](releases/stage-evidence-v0.9.0.md).
  The work journal's sign-in mode (#2079) waits for hosted sign-in.
- **Harden what shipped** ([milestone 68](https://github.com/akoita/draft-loop/milestone/68),
  #2112, #2140–#2143, admitted 2026-11-04) makes those releases safe to depend
  on without a paid model run. The desktop acceptance passes beside a running
  server, the [server threat model](security/server-threat-model.md) covers
  every server runtime (#2135), and a real Claude Code session
  [walked the work journal](evaluation/work-journal-walk.md). The review's gaps (#2144–#2148) are closed below.
- **Agent channel ready to use** ([milestone 69](https://github.com/akoita/draft-loop/milestone/69),
  #2147, #2149–#2151, #2158–#2161, admitted 2026-11-04) gives coding agents a
  token that reaches only the work journal instead of the owner token. The
  review link opens the panel, Home counts waiting notes, and `draft-loop` runs
  from a clone. A real Claude Code session
  [walked it](evaluation/agent-token-walk.md); `server-v0.15.0` is on staging.
- **Connect a coding agent from the panel**
  ([milestone 88](https://github.com/akoita/draft-loop/milestone/88), #2427,
  #2428, admitted 2026-11-07). The Work journal panel creates an agent token
  and shows the configuration to paste into Claude Code, Codex or another MCP
  agent. Agent tokens for signed-in hosted accounts come with hosted sign-in.
- **Agents can work your applications**
  ([milestone 89](https://github.com/akoita/draft-loop/milestone/89),
  #2437–#2442, merged 2026-11-07, [walked](evaluation/agent-plugin-walk.md)
  with real Claude Code). Agent tokens get scopes, and agents can
  list applications, add a job from pasted text and follow a run. "Connect an
  agent" moves to the Agents section of the workspace settings,
  and Redakloop installs as a Claude Code plugin. Runs, drafts and evidence
  tools follow in a later milestone; hosted agent tokens wait for hosted
  sign-in.
- **Make the agent interface visible** (#2534, #2535). New agent tokens get
  every scope the plugin uses, and a refusal names the missing one. The
  plugin adds `/draftloop:applications` and `/draftloop:status`, with matching
  MCP prompts for other hosts, and agents can read a job's text. The plugin
  folder is also an Agent Plugins 1.0.0 package (#2537), so agents beyond
  Claude Code can install it.
- **Agents read your exported CV and saved drafts** (#2569). A `drafts:read`
  scope, never ticked by default, lets an agent read the CV exported as
  Markdown and the saved cover letters and interview questions.
- **Review and decide from your assistant**
  ([milestone 114](https://github.com/akoita/draft-loop/milestone/114),
  #3406–#3413, admitted 2026-12-04). An assistant reads a run's review
  (`review:read`, `get_review`) and the credit balance, shows the review as a
  card in the chat (MCP Apps), and emails the person when a run waits for
  them. Then, with `review:decide`, it decides findings, edits blocks and asks
  for a revision. Approval and export from the chat need the person's own
  click and follow in a later milestone.
- **Journal the work that never became a pull request**
  ([milestone 116](https://github.com/akoita/draft-loop/milestone/116),
  #3450–#3454, #3458, admitted 2026-12-05). Notes carry an outcome (`fixed`,
  `diagnosed`, `configured`, `decided`) with a proof line that caps the CV
  verb. The Stop hook adds a checkpoint after long concluded work, Codex gets
  the hook, "journal this" runs `/log-session`, and the inbox shows each
  outcome. No paid model run. Settings > Agents can limit notes to shipped
  work (#3458).
- **Agents start runs within a monthly spend cap** (#2599–#2602, in
  progress). A `runs:start` scope, never ticked by default, carries a monthly
  US dollar cap; each run reserves the workspace's per-run cost limit
  against it (#2599). `estimate_run`, `start_cv_run` and the
  `/draftloop:start-run` skill use it (#2600), and so do
  `draft_cover_letter` and `draft_interview_prep`, each draft reserving its
  cost cap (#2601). `evidence:write` follows.
- **Protect self-hosted data and harden the API edge**
  ([milestone 70](https://github.com/akoita/draft-loop/milestone/70), #2144–#2146,
  #2148, #2169, #2170, #2172, #2173, admitted 2026-11-04) closes the server
  threat model's gaps without a paid model run. A clone's stack no longer
  shares an installed stack's data, the API limits request rates, the owner
  token can be replaced, and the desktop hands a remembered token only to a
  server that proves it holds it; `server-v0.16.0` goes to staging.
- **Learn your writing preferences from review**
  ([milestone 74](https://github.com/akoita/draft-loop/milestone/74), #2249–#2253,
  #2256, #2257, #2265, #1102, admitted 2026-11-05) makes memory explicit in
  the [memory model](architecture/memory.md) and its domain catalog. Redakloop
  now suggests a writing preference when review choices repeat, and the person
  accepts or dismisses it on Home or in the API.
  It also keeps skipped interview answers in transcript evidence and adds a
  content-free [tracing port](architecture/runtime-and-trust.md#run-traces). No
  paid model run.
- **Find an application fast**
  ([milestone 76](https://github.com/akoita/draft-loop/milestone/76), #2277–#2279,
  admitted 2026-11-06) keeps Home usable with many applications: search,
  status chips, sort, and a Cards or List view, remembered per device. Screen
  logic only, with no data change. No paid model run.
- **Folders on Home**
  ([milestone 77](https://github.com/akoita/draft-loop/milestone/77), #2280–#2283,
  admitted 2026-11-06) groups applications into one-level folders on the
  client-server version: a foldable section per folder, then No folder and
  Archived, with Move to in each application's menu. Deleting a folder never
  deletes an application. The local-first desktop shows no folders. No paid
  model run.
- **Tell career evidence and career profile apart**
  ([milestone 78](https://github.com/akoita/draft-loop/milestone/78), #2297–#2299,
  admitted 2026-11-06) makes the two career concepts read as one pipeline.
  Home shows a "Your career" panel with two numbered steps, both career pages
  share a switch, and each page points to the other's job with Show everything. Shared screens,
  so the web and the desktop both change. No data change and no paid model run.
- **Interview-safe facts and pull request import**
  ([milestone 75](https://github.com/akoita/draft-loop/milestone/75), #2258–#2263,
  admitted 2026-11-05, built 2026-11-06) lets each fact or section say where
  it may be used: CV and interview, interview only, or never said. Unset means
  CV, so nothing changes until the person marks a fact. Interview questions
  and cover letters follow it; CV runs follow in #2304. Merged pull requests
  exported with `gh` become cited evidence, each repository held back until
  the person allows it. Agent channel errors say whether a retry helps. Web
  only; no paid model run. Stored run spans (#1103) moved out of the sprint.

### Next — Guided career interview

Redakloop helps candidates tell their career story, not only accept files
([#1030](https://github.com/akoita/draft-loop/issues/1030)). The text
interview is built in
[milestone 71](https://github.com/akoita/draft-loop/milestone/71), issues #2174
to #2179 plus #2188 and #2189:

- **Topics.** It proposes what the record leaves untold: roles without an
  outcome, untold periods and themes, and skills target jobs ask for.
- **Method.** A coach-style interviewer follows the
  [method guide](reference/career-interview-method.md); each question is
  checked against its rules before the candidate sees it.
- **Evidence.** A summary becomes `transcript` evidence only once the
  candidate confirms it, with the tier they pick.

A [walk with Sonnet](evaluation/career-interview-walk.md) passed for
US$0.035.

[Milestone 72](https://github.com/akoita/draft-loop/milestone/72) adds
[voice input](reference/voice-input.md) (#2199 to #2203): Whisper base runs
in the browser from files the server serves, so audio never leaves the
device. The archive now holds interview sessions, and the interviewer varies
its openings. Next: showing that a run cites a confirmed answer. Voxtral as an
EU server fallback waits until the browser model proves too slow.

[Milestone 84](https://github.com/akoita/draft-loop/milestone/84) (#2337 to #2339)
makes the interview read as a conversation: chat bubbles, a writing
indicator while the interviewer replies, the session's topics beside the chat,
quick replies as chips, and the summary as a card in the chat. A server with
no interviewer model now says so before offering topics.

[Milestone 85](https://github.com/akoita/draft-loop/milestone/85) (#2359
to #2363) adds **Talk live**, a spoken conversation on one topic
([live conversation](reference/voice-input.md#live-conversation)). Google
Cloud speech in the EU hears the candidate and speaks the questions, while
Claude stays the interviewer behind the method-guide check. Talk live works on
the signed-in screen too (#2393). Each reply starts with a short spoken
acknowledgement and plays sentence by sentence, and each turn logs its step
timings (#2409). Voxtral is the planned second speech adapter.

[Milestone 86](https://github.com/akoita/draft-loop/milestone/86) (#2401
to #2403) makes the conversation immersive. Talking live opens a voice stage:
the question in large type and an orb that moves with whoever speaks. The
written chat leads with the question being answered, and each topic carries a
short title from the record instead of a long reason.

[Milestone 87](https://github.com/akoita/draft-loop/milestone/87) (#2418
to #2420) puts the career interview's fixed texts in the screen's language:
the screen words topic reasons and the opening offer, and the interviewer's
safe sentences and the evidence file follow the conversation's language.

### Next — Multi-language support

A candidate gets French CVs, cover letters and interview questions from French
or English evidence, then uses the screens in French
([rollup #2336](https://github.com/akoita/draft-loop/issues/2336)). English
stays the source language.

| Milestone                                               | Outcome                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------- |
| [79](https://github.com/akoita/draft-loop/milestone/79) | Documents in the application's language, French first, with its checks |
| [80](https://github.com/akoita/draft-loop/milestone/80) | Every screen string goes through Lingui; nothing visible changes       |
| [81](https://github.com/akoita/draft-loop/milestone/81) | Screens in French, with a language switch                              |
| [82](https://github.com/akoita/draft-loop/milestone/82) | French evidence recognised and retrieved for English and French jobs   |
| [83](https://github.com/akoita/draft-loop/milestone/83) | French quality scored against the English rubric (#583)                |

Each application can choose its document language; it defaults to the
workspace's, and New application proposes the pasted job's own language.
French is labelled beta until milestone 83 records a result that meets the
English bar.

### Next — Manual parity: review and export

An editorial critic that judges fit, missing strongest evidence, register and
sendability, with a ready-to-send verdict; a stop rule based on author and
critic agreement or the person's decision; pause and resume when a
subscription session reaches its limit; a professional two-page DOCX/PDF
export; and an observation across all four references. Issues are created
after the #878 stage decision.

### Next — Prepare an application

The career record can serve the interview as well as the CV
([#1995](https://github.com/akoita/draft-loop/issues/1995)). It is shaped with
the guided career interview (#1030), which shares its debrief and voice parts.

**Built:** questions from the job post.
A **Prepare** panel on each application on the web, built in
[milestone 73](https://github.com/akoita/draft-loop/milestone/73) (issues
2215 to 2218), drafts interview questions, each with a talking point, and a
cover letter. Every item
cites career facts, never a withheld fact or a number no fact holds, and facts
join only within one role. Four capped
[walks](evaluation/application-material-walk.md) cost US$0.089 in all; the
fourth, on prompt `application-material-v4`, passed every check.

**Building:** cover letters you keep, in
[milestone 91](https://github.com/akoita/draft-loop/milestone/91). Each draft
is saved with its application as a version you can reopen or delete (#2477).
Then, in order: guidance on tone, length and emphasis (#2478), a human voice
from your own writing samples (#2479), editing per paragraph (#2480), Word and
PDF export (#2481), a research brief from your uploads and current public
sources (#2482), and a capped walk with a blind writing test (#2483).

**Building:** an interview preparation guide, in
[milestone 95](https://github.com/akoita/draft-loop/milestone/95), which
replaces interview questions in the Prepare panel. The candidate describes the
interview and picks an essential guide (capped at US$0.20) or an extensive one
(US$0.40). Research on the employer, the role and the field comes first and
keeps recent, rated sources. Every sentence then cites a career fact, an
admitted gap or a finding, and never-say entries never reach a model. Issues
2615 to 2622 and 2632 are built; a capped paid walk (#2623) is left.

**Built:** usage level, in
[milestone 75](https://github.com/akoita/draft-loop/milestone/75). Each fact or
section says where it may be used: CV and interview, interview only, or never
said. This is separate from the tiers that control what reaches a provider.
Interview questions use only interview-allowed facts, and a cover letter only
CV facts. **Next:** CV runs leave out interview-only and never-say facts
(#2304).

After milestone 91, and not waiting for CV quality parity (#1309), since none
of it claims CV quality:

- **Agent channel first.** An approved-facts read tool on the local MCP
  server (#1403) lets a candidate prepare inside Claude or another agent. It
  needs an amendment to ADR 0011 D17, because today's tools cover CV runs only.
- **Then Redakloop's own steps.** The claim check run on written answers, debriefs saved as candidate-provided evidence after
  approval, rehearsal, and answers to recurring application questions.

A no-code test before two real interviews decides whether the rollup is
admitted.

### Later — Harness observability and evaluation

The author–critic harness is well guarded but hard to see into
([#1101](https://github.com/akoita/draft-loop/issues/1101)). Failed author
attempts have kept no token usage, no proposal and only capped diagnostics, so
root causes needed one-off studies such as
[author correction reliability](evaluation/author-correction-reliability.md).
Four ordered phases, each closed by a gate:

1. **See every run.** Content-free OpenTelemetry GenAI spans emitted at the
   orchestrator's author, critic and retrieval ports, stored beside run
   history, with an opt-in localhost export for development (#1102–#1104).
   Gate: a failed author attempt can be diagnosed from its trace alone.
2. **Measure the critic.** A binary failure taxonomy labelled on synthetic
   cohorts, critic agreement rates per category, and a local live eval suite
   that never runs in hosted CI (#1105–#1107). Gate: critic rates recorded
   for the economy pair on a held-out set.
3. **Explain each round.** Finding-to-change attribution, a run timeline with
   score trajectory, and a plain reason the loop stopped (#1108–#1110). Gate:
   every revised block links to the finding it addresses.
4. **Tighten the loop.** Bounded `validate_proposal` and `search_evidence`
   author tools on the API adapters, targeted patch revisions, and stopping
   on finding resolution (#1111–#1113). Gate: fewer rejected author attempts
   and no regression on the phase 2 suite.

Spans and eval records stay local and content-free; message content is
captured only for invented fixtures. Model internals are out of scope: the
hosted reference pair cannot be inspected, so interpretation means explaining
behaviour from structured records.

### Later — Model pair benchmark

Default model pairs are still configuration choices. Runs on one application
cannot rank models: code changes between runs, and provider behaviour drifts.
In December the Sonnet 5.5 writer began writing thin first drafts at medium
effort with identical inputs (#3830). Rollup
[#3943](https://github.com/akoita/draft-loop/issues/3943) plans a repeatable
benchmark instead.

```mermaid
flowchart LR
  cases["Synthetic cases<br/>with case packs"] --> runner["Matrix runner<br/>pairs × cases × repeats"]
  runner --> gates{"Hard gates<br/>no invented claims,<br/>few failures"}
  gates -- pass --> scores["Scores: recall, coverage,<br/>findings left, judge, cost"]
  scores --> pick["Per tier: cheapest pair<br/>within the quality margin"]
  pick --> defaults["Dated score per pair,<br/>new defaults"]
  defaults --> canary["Drift canary on<br/>model or prompt changes"]
```

- **Pairs:** writer and critic from different companies, each with a pinned
  reasoning effort. The first set crosses Haiku 5.5 and Sonnet 5.5 writers
  with GPT-6 Luna and GPT-6.1 Terra critics.
- **Cases:** synthetic fictional cases only (ADR 0011, D16), sized like a
  real career profile, including roles outside software and French cases.
- **Decision rule:** drop pairs that fail a hard gate; per tier, keep the
  cheapest pair within a set quality margin of the best, within the tier's
  cost target (#1597).

The free steps (cases, runner, judge, exact pricing) can enter any sprint. The
pilot and the benchmark are paid runs, each started only on the owner's go
with a cap, and never in GitHub Actions.

**Exit criterion:** every tier's default pair has a dated benchmark score, and
a drift canary re-checks it after each model or prompt change.

### Later — Faster server cold starts

Every hosted service scales to zero, so a cold start is on the user's path.
Rollup [#3955](https://github.com/akoita/draft-loop/issues/3955) shortens it
in ordered phases, each closed by a gate:

1. **Node bundles and a baseline.** The page fetcher, MCP server and worker
   start bundles instead of compiling TypeScript at start, as the API does
   (#3956), and a script records each image's cold start and memory (#3957).
2. **Bun AOT spike.** Build the fetcher, MCP server and API with Bun 1.5's
   ahead-of-time compiler on a branch and check the known risks (#3958).
3. **Pilot, one service at a time.** Fetcher, then MCP server, then API, each
   with a Node build kept for rollback until clean-up.

The worker, tests, web build, desktop client and phone app stay on Node.

**Exit criterion:** each migrated service starts faster than its recorded
Node baseline, with warm API latency within 10% of it, and no rollback was
needed for two releases.

### Later — Production-ready beta

Complete signed installers, safe migrations and updates, backup/restore, crash
recovery, rollback, package diagnostics, accessibility review, ATS and
cross-viewer DOCX/PDF compatibility, dependency and supply-chain checks, and
visible retention/deletion controls with opt-in content-free diagnostics.

The hosted service also needs its legal pack before other users join: privacy
policy, terms, legal notice, record of processing and impact assessment.
Drafts for lawyer review are in [docs/legal](legal/README.md) (#2003); the
open questions listed there go to the lawyer before phase 2.

**Exit criterion:** Signed releases upgrade and roll back repeatably, preserve
workspace history, and pass supported-platform acceptance with known
limitations.

### Later — Job suggestions and job board

Planned 2026-11-25 under [#1361](https://github.com/akoita/draft-loop/issues/1361),
after the first production version and without dates. Phase 1 suggests jobs
that fit a candidate's evidence; phase 2 lets employers post jobs on Redakloop.

```mermaid
flowchart TD
  now["First production version"] -->|live and stable| p1["Phase 1: job suggestions<br/>#3341 sources, #3342 suggestions,<br/>#3343 small sites, #3344 agents"]
  p1 -->|10 real users, licence go| j5["#3345 licensed feeds"]
  p1 -->|in real use, legal review| p2["Phase 2: job board<br/>#3346 post, #3347 answer, #3348 spread"]
  p2 -->|AI Act legal review| b4["#3349 employer-side ranking"]
```

- **Sources.** Official APIs, employer-published job feeds (public ATS
  boards and schema.org `JobPosting` pages) and single pages the user picks
  from a search. Bulk crawling of job boards is never allowed. Large job
  platforms offer no open API for this use today, so licensed feeds wait for
  the 10-user gate.
- **Matching.** The requirement-to-evidence map in reverse: hybrid search
  and a reranker shortlist on our servers, and a small model explains only the
  top 10, citing evidence. Each step has a per-user limit, a cost cap and a
  kill switch.
- **Agents.** MCP tools for suggestions and search behind opt-in `jobs:read`
  and `jobs:search` scopes; `add_job` turns any pick into an application.
- **Law.** A job finder the candidate starts and controls is outside the EU AI
  Act's high-risk list. Ranking applicants for employers is inside it, so
  #3349 waits for legal review. Redakloop never applies for the user.

### Later — Public career page

Planned 2026-12-29 under [#4366](https://github.com/akoita/draft-loop/issues/4366),
after the CV quality gate (#1309) and without dates. A person turns their
career profile into one short page and publishes it with a link that opens
without an account.

1. **Private page (#4367).** Redakloop prepares the page; the person edits and
   previews it. Nothing can be published yet.
2. **Publishing (#4368).** The link, taking it down, updates the person
   accepts, a report link and the legal texts.

Withheld facts never reach the page, and each line links to its public source
or says that the person stated it. Agents cannot publish.

### Later — Controlled expansion

Encrypted sync and coach review remain gated by the CV workflow;
multilingual support moved to [Next](#next--multi-language-support). Cover letters are drafted by the Prepare panel (milestone 73,
under [Prepare an application](#next--prepare-an-application)), and application answers move there too.
Two items have their own rollups:

- **Freelance mission dossiers**
  ([#1996](https://github.com/akoita/draft-loop/issues/1996)): skills dossiers
  for consultants from the same engine, admitted only after a no-code market
  test and the run cost target (#1597).
- **Pull requests as evidence**
  ([#1997](https://github.com/akoita/draft-loop/issues/1997)): the first
  portfolio import, from a file the candidate exports, defaulting to the
  `sensitive` tier.
- **Work journal from coding agents**
  ([#2018](https://github.com/akoita/draft-loop/issues/2018)): the live
  counterpart of #1997. A coding agent records notable work through the MCP
  server as it ships, and the candidate approves each note into career
  evidence.

Additional providers, including local models, are integrated only after the
main CV use cases work with the Anthropic and OpenAI reference pair, and each
gets its own model profiles. Cloud accounts, shared workspaces, external tools,
and application submission each require a separate architecture and
threat-model decision.

## Explicitly deferred

- Retrieval and index-version enforcement of bound CKB selection snapshots,
  normalized facts, source repair, reactivation, and cross-store writer
  coordination.
- Automatic move inference, reconciliation of unknown entries, background
  refresh, time-based freshness, and automatic retirement or deletion. The
  path-free lifecycle projection does not perform those actions or establish
  index freshness.
- Remote embeddings or a vector database before the local lexical baseline
  proves value and receives a separate architecture/privacy decision.
- Cloud sync, accounts, multi-tenancy, uncontrolled web research, job
  discovery outside the [job suggestions stage](#later--job-suggestions-and-job-board),
  messaging, publishing, or application submission.
- General availability of additional artifacts before the CV workflow has
  outcome evidence.

## Success measures

Primary product measures are factual-invariant violations, required-section and
chronology preservation, CKB isolation, source/index freshness,
relevant-achievement recall, citation accuracy, irrelevant retrieval context,
requirement coverage, research-approval compliance, policy violations, useful
critic findings, ATS/visual readiness, review time, editing effort versus the
private manual baseline, approval/export completion, provider cost, and user
confidence. Test count, model count, and document count are activity indicators,
not product success.

## Stage evidence

Each stage exit records the achieved status level and date, acceptance criteria
and supported-platform results, product measures and representative-case
limitations, release tag and artifact manifest with checksums/SBOM, known
limitations, unresolved risks, and the next decision. Until those references
are recorded here or in a linked repository artifact, a stage is not Validated
or Released.

## Review cadence and change log

Review this roadmap after each stage decision, material pilot evidence, or at least
monthly while active development continues. A material change states what
changed, why, and what moved out to make room. Every stage exit also produces a
versioned release using [the release procedure](operations/releasing.md) only
when its release criteria are satisfied. A stage ended with unmet criteria
records that negative decision explicitly and does not create a release.

The entries below record material product and stage decisions. Git history and
issues retain implementation chronology.

| Date       | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Product implication                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-29 | Planned a public career page under #4366: a short page made from the career profile, published by the person with a link.                                                                                                                                                                                                                                                                                                                                                                                                                                             | The owner approved the plan. It starts after the CV quality gate, so the current priorities do not change.                                                                                                                                                                                                                                                                                                                                                    |
| 2026-12-27 | Started simplifying the code base under #4268, in seven steps: unused desktop commands, generated files, the v0.8 desktop import (#3180), the local workspace commands of the CLI (#4287), code nothing used any more with the consented-pilot harness and the synthetic scenario runner (#4293), one storage engine with SQLite and the never-enabled semantic and hybrid retrieval modes removed (#4298), one typed API client (the port's second round of data checks went in #4301, and the screens call the API directly since #4303, #4305 and #4309), one source for data shapes (the checks nothing called went in #4311; the career profile and job requirements reach the screens in the API's own types since #4313, the review views are built once since #4314, and the evidence search shapes live only in the schemas since #4316, as do the field checks of the career profile since #4317 and of a run's context since #4318), retired prompts (one author prompt and one critic prompt since #4323; the pilot's captures and the pinned extraction prompts went in #4324), then slimmer tests (shared fixtures since #4326). The evidence and security packages, each used by one other package, were folded into it (#4327). Screen modes and fields no host uses went in #4333, and functions only tests called in #4335. | The owner asked for a simpler architecture and a smaller code base, and approved all seven steps. No product capability on the server changes. CV tests run with `pnpm cv:test`. |
| 2026-12-26 | Added [read-only review sharing](features/review-and-export.md#share-a-review-read-only) (#4151): a person shares a frozen copy of one review with chosen accounts, or with any signed-in account that has the link. | The owner asked for it and approved the design, as an exception to the freeze on new scope. No model call, email or paid service; comments, invitations by email and sharing by agents are left out. |
| 2026-12-26 | Started faster runs under #4127 (#4128–#4131): time each phase and model call, then stop a run from waiting on local preparation that its writer and critic never read. | The owner made speed the next goal after CV quality. Each step must leave the requests to the models unchanged, so the freeze on new scope holds and no paid run is needed. |
| 2026-12-26 | Published the desktop client [v0.12.0](https://github.com/akoita/draft-loop/releases/tag/v0.12.0) with [release evidence](releases/stage-evidence-v0.12.0.md) after [#4161](https://github.com/akoita/draft-loop/pull/4161): Copy buttons work in the window, and **Server > Open the shared link you copied** opens a shared review there. | The window refused clipboard writing, so every Copy button failed, and shared links opened only in a browser. |
| 2026-12-25 | Published the desktop client [v0.11.0](https://github.com/akoita/draft-loop/releases/tag/v0.11.0) with [release evidence](releases/stage-evidence-v0.11.0.md) after [#4104](https://github.com/akoita/draft-loop/pull/4104): sign-in opens in the system browser, the session lasts between launches, the first launch offers redakloop.com, and the app shows the Redakloop icon. | Passkeys and Google do not work inside the client's window, and a new install opened the local server instead of the hosted service. |
| 2026-12-25 | Published the desktop client [v0.10.0](https://github.com/akoita/draft-loop/releases/tag/v0.10.0) with [release evidence](releases/stage-evidence-v0.10.0.md) after [#4097](https://github.com/akoita/draft-loop/pull/4097). | v0.9.0 lacked the server token proofs, the translated shell and the Redakloop name. The release adds no capability and claims no CV quality result. |
| 2026-12-24 | Started a screen redesign, one group of views at a time: first the menu, the phone's bottom bar, Home, and the Applications and Settings pages the menu opens. | The owner asked for a calmer interface on desktop and phone. It adds no capability, so the freeze on new scope holds. The owner approved that first step, so the CV review comes next, then the other views. |
| 2026-12-21 | Refreshed the roadmap to the owner's direction decision (Linear ABO-118): send the first invites now, freeze new scope until CV quality parity (#1309), dated goals (parity by 2027-01-31, 5 of the first 10 testers sending a CV by 2027-03-31) and a freeze threshold for the hosted service. Recorded milestones 112 to 118. | The roadmap had stopped steering: it described milestone 112 while releases were at 117. New artifact types and feature areas wait for parity; CV quality, tester fixes, running cost, security and privacy continue. Nothing new was admitted. |
| 2026-12-19 | Planned [faster server cold starts](#later--faster-server-cold-starts) under #3955 (#3956–#3958): bundle the page fetcher, MCP server and worker on Node, record a baseline, then a Bun 1.5 AOT spike on the fetcher, MCP server and API. | Every hosted service scales to zero, so cold starts reach users. The worker, tests, web build, desktop client and phone app stay on Node. Nothing moved out: the issues are unscheduled. |
| 2026-11-25 | Planned [job suggestions and a job board](#later--job-suggestions-and-job-board) under #1361 (#3341–#3349), after the first production version. ADR 0011 phase 4 now allows employer-published job feeds and pages the user picks from a search.                                                                                                                                                                                                                                                                                                                      | Large job platforms have no open API for this use, so phase 1 starts from free employer feeds and adds no paid service before 10 real users. Employer-side ranking waits for legal review. Nothing moved out: the issues are unscheduled.                                                                                                                                                                                                                     |
| 2026-11-25 | Added job ad trap protection to milestone 112 (rollup #3333, #3334–#3338): some job ads carry instructions meant for AI writing tools, often as hidden text, and a draft that follows one gives the candidate away.                                                                                                                                                                                                                                                                                                                                                   | The rule screener flagged 2 of 12 synthetic sentences of this kind and URL import kept hidden text. No new model call or paid service.                                                                                                                                                                                                                                                                                                                        |
| 2026-11-23 | Closed milestone 111 and admitted [milestone 112](https://github.com/akoita/draft-loop/milestone/112): the cover letter writing kit, check and annotated draft (#3278–#3282), two draft fixes from the live eval (#3296, #3160), the prompt regression gate (#2836), API compression (#3258) and the refusal fallback switch (#3275). #3293, #3161, #3184 and #3191 went back to the backlog. | Rollup #3276 was approved and its warning is live; the eval suite (#1107) is done, which unblocks the gate. Operator notifications still wait on the operator API split (#3135). |
| 2026-11-22 | Filed the rollup #3276 (#3277–#3283): cover letters become material the candidate rewrites. A warning ships first (#3277, milestone 111); a writing kit, a check of the candidate's own letter and an annotated draft follow, with the full draft kept behind an accepted risk. | A letter written entirely by a model can be spotted by recruiters and AI-detection tools and can count against the application, unlike a CV built from career facts. The value is in the material: requirements to answer, facts that prove them, dated employer facts. Unscheduled after #3277. |
| 2026-11-21 | Closed milestone 110 and admitted [milestone 111](https://github.com/akoita/draft-loop/milestone/111): drafts for roles outside software (#3087–#3091), tester feedback replies and usage funnel (#2876, #2878, #2834, #3245), end-to-end traces (#3238), Vertex and refusal checks (#3121, #3120); the eval suite and regression gate (#1105, #1107, #2836) below the cut line. | The first testers will not all be engineers, and the engine is tuned only on software roles (#3086). #1107 depended on #1105, open in 106, so both moved together. Operator notifications wait on the separate operator app (#3142). |
| 2026-11-19 | Admitted [milestone 110](https://github.com/akoita/draft-loop/milestone/110) (#3110–#3114 and 25 carried issues): run production as if it had real users, with production measures (tracing, audit, model-call guards, evals, drills) beside user-facing work. Milestone 104 closed with its open items moved to 110.                                                                                                                                                                                                                                                 | No invites are out yet; the measures a live agentic service needs come before the first wave rather than after.                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-19 | Filed rollup #3157 (#3158–#3164) under #2248: enforce proven CV writing rules and keep each candidate's rules in the existing structured homes.                                                                                                                                                                                                                                                                                                                                                                                                                       | Rules held only as prompt text get ignored, and a free-text memory file drifts. Checks and versioned settings can be enforced, recorded per run and protected per tier. Unscheduled; items #3159 and #3160 need a capped comparison run before release.                                                                                                                                                                                                       |
| 2026-11-19 | Filed rollup #3086 (#3087–#3091): extend drafting quality beyond software roles, starting with fictional non-tech evaluation cases. Testers are told in the app which roles are tuned so far.                                                                                                                                                                                                                                                                                                                                                                         | An audit found the engine role-neutral but every quality evaluation on software engineering, so quality for other roles is unmeasured. Testers from other fields may join, so the app states the limit and that more professions are planned.                                                                                                                                                                                                                 |
| 2026-11-18 | Filed the suggested profile updates rollup #3065 (#3066–#3076) under the agent memory rollup #2248.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Nothing a run learns reaches the career profile today. Accepted suggestions cite the person's own words, cost no model call and count as review; agents only suggest. Unscheduled until a sprint admits it.                                                                                                                                                                                                                                                   |
| 2026-11-18 | Filed the coach and HR rollup #3040 (#3041–#3053) under phase 3 (#1360): P0 legal and minimum screens, P1 the candidate in the loop, P2 running a practice.                                                                                                                                                                                                                                                                                                                                                                                                           | Professional users hold third parties' CVs, so the organisation is the controller and Redakloop its processor. Ranking applicants for an employer stays out of scope. Nothing moved out: the issues are unscheduled until a sprint admits them.                                                                                                                                                                                                               |
| 2026-11-17 | Planned the next sprint: finish milestones 103 and 104 for the first invites, and add [milestone 109](https://github.com/akoita/draft-loop/milestone/109) (#2894–#2897), code projects as career evidence. Moved the feedback triage (#2875, #2877) and the Keycloak upgrade (#2892) into 104, split the security review (#2832) into #2934–#2936, and added a phone-width audit (#2937).                                                                                                                                                                             | Each sprint pairs launch readiness with one new user feature. Replying to members (#2878) waits for milestone 105, because it sends mail outside the app.                                                                                                                                                                                                                                                                                                     |
| 2026-11-16 | Planned the [test version](#now--test-version) as milestones 103–107 (#2828–#2836): two before the first invites, three after. Closed milestones 91 and 95–98, moving their open issues into the new milestones, and closed the delivered rollups #2479 and #2482.                                                                                                                                                                                                                                                                                                    | The owner made an invite-only test version the priority, with production readiness to follow while testers use it. Not everything ships before launch: only what a tester would hit on day one, or what would make an incident unrecoverable.                                                                                                                                                                                                                 |
| 2026-11-08 | Took #2534 and #2535 to make the agent interface visible: token defaults, scope refusals, application commands and `get_job_text`.                                                                                                                                                                                                                                                                                                                                                                                                                                    | The owner could not find how to list applications from Claude Code: tools never appear in its `/` menu, and new tokens had only the journal scope. Reading drafts and starting runs stay planned for later milestones.                                                                                                                                                                                                                                        |
| 2026-11-07 | Moved interview preparation from Later to Next as [Prepare an application](#next--prepare-an-application), and admitted [milestone 91](https://github.com/akoita/draft-loop/milestone/91), cover letters you keep (#2477–#2483), starting with saved drafts per application.                                                                                                                                                                                                                                                                                          | The owner writes cover letters and prepares interviews in general AI apps today; keeping both in Redakloop raises its value. None of it claims CV quality, so it does not wait for #1309.                                                                                                                                                                                                                                                                     |
| 2026-11-07 | Admitted the public test version (rollup [#2456](https://github.com/akoita/draft-loop/issues/2456), #2457–#2464, #2487): an invite-only beta of about 25 people on the hosted service, with sign-in, a free Beta plan of three economy runs, a monthly spend pool, invite codes and an account cap, a waitlist, published legal pages, a retention job and browser error reporting. The beta calls Claude through the direct API, with the transfer outside the EU disclosed and recorded as a dated exception to ADR 0011.                                           | Testers can try Redakloop before the quality gate (#1309) passes; the beta claims no CV quality. Paid plans still need an EU Claude route and the lawyer's review. Infrastructure for the beta is tracked in the private repository.                                                                                                                                                                                                                          |
| 2026-11-07 | Admitted [milestone 90](https://github.com/akoita/draft-loop/milestone/90) (#2443–#2445): a [feature catalog](features/README.md) that replaces the Current state table, feature pages, and engineering guides for common changes, with no paid model run.                                                                                                                                                                                                                                                                                                            | The owner asked for a catalog kept current with the project and guides that extend AGENTS.md as the codebase grows. `pnpm lint:docs` now fails when the catalog misses a feature page or an MCP tool.                                                                                                                                                                                                                                                         |
| 2026-11-07 | Admitted [milestone 89](https://github.com/akoita/draft-loop/milestone/89) (#2437–#2442): scoped agent tokens, MCP tools for applications, job intake and run status, a Coding agents section in the workspace settings, and a Claude Code plugin.                                                                                                                                                                                                                                                                                                                    | The owner wants Redakloop agent-friendly across its features, not only the Work journal, with the Claude Code plugin marketplace and Codex as first clients. Self-hosted only and no paid model run; runs, drafts and evidence tools come next.                                                                                                                                                                                                               |
| 2026-11-07 | Admitted [milestone 88](https://github.com/akoita/draft-loop/milestone/88) (#2427, #2428): the Work journal panel shows how to connect a coding agent, with a one-click agent token and a ready-to-copy MCP configuration for Claude Code, Codex and other agents.                                                                                                                                                                                                                                                                                                    | The owner asked for setup help where the switch is, as other apps offer. Signed-in hosted accounts still get no agent token, so the panel says so; no paid model run.                                                                                                                                                                                                                                                                                         |
| 2026-11-06 | Built [milestone 75](https://github.com/akoita/draft-loop/milestone/75) (#2258–#2263). An unset usage level reads as `cv`, not `never-say`. CV runs filtering usage moved to #2304, and stored run spans (#1103) left the sprint.                                                                                                                                                                                                                                                                                                                                     | The owner chose `cv` for unset levels, so existing CVs keep every fact. CV filtering needs a source-chunk filter, and the span store needs room in two frozen hotspot files: each is its own one-PR issue.                                                                                                                                                                                                                                                    |
| 2026-11-06 | Admitted [milestone 78](https://github.com/akoita/draft-loop/milestone/78) (#2297–#2299): a "Your career" panel on Home, numbered tabs on the career pages, and signposts between Career evidence and Career profile.                                                                                                                                                                                                                                                                                                                                                 | The owner saw that people may confuse the documents they give with the facts Redakloop builds, and approved the recommended set: names and pages kept, structure and wording changed.                                                                                                                                                                                                                                                                         |
| 2026-11-06 | Admitted two Home sprints with no paid model run. [Milestone 76](https://github.com/akoita/draft-loop/milestone/76) (#2277–#2279): search, status filter, sort and a List view for applications. [Milestone 77](https://github.com/akoita/draft-loop/milestone/77) (#2280–#2283): one-level application folders, with storage, API and Home sections.                                                                                                                                                                                                                 | The owner asked for Home to stay usable with many applications and approved the proposal. Folders, not tags, keep one section per application; deleting a folder never deletes applications.                                                                                                                                                                                                                                                                  |
| 2026-11-05 | Admitted two sprints with no paid model run. [Milestone 74](https://github.com/akoita/draft-loop/milestone/74) (#2249–#2253, #2256, #2257, #2265, #1102): the memory model, preferences suggested from review choices, interview transcript turns and a tracing port. [Milestone 75](https://github.com/akoita/draft-loop/milestone/75) (#2258–#2264, #1103): usage level on facts, pull request import, stored spans and retryable agent-channel errors.                                                                                                             | The owner asked for the next milestones, each mixing a user-facing feature with platform work. Usage level and pull request import build features; they claim nothing about CV quality, so they do not wait for #1309.                                                                                                                                                                                                                                        |
| 2026-11-05 | Renamed the current stage from Local-first final to CV quality parity: its gate (#1309) is now the quality check before production. Closed the local-first release (#1308) as superseded by the v0.9.0 desktop client, closed the done interview rollup (#1030) and the desktop-only sensitivity issues (#874, #886, #894, #897), and closed the deferred milestone 32, leaving its other issues in the backlog.                                                                                                                                                      | The roadmap names the gate that still blocks production instead of a retired local-first release.                                                                                                                                                                                                                                                                                                                                                             |
| 2026-11-05 | Admitted the Prepare an application sprint ([milestone 73](https://github.com/akoita/draft-loop/milestone/73), #2215–#2218): a Prepare panel drafts a cover letter or interview questions from the career record, each item citing facts, with consent, screening and a US$0.50 cap per request. Four capped [walks](evaluation/application-material-walk.md), US$0.089 in all, tightened the prompt to `application-material-v4`: numbers in words, joins only within one role, the candidate's own voice.                                                           | The owner asked for a user-facing feature each sprint. It reuses the career record and the interview's Claude route; it does not claim CV quality, so it does not wait for #1309.                                                                                                                                                                                                                                                                             |
| 2026-11-05 | Tightened the critic before the next #1307 scoring run, with no paid model run: findings name their claim, section or requirement (`cli-critic-v11`, #2232), the omission check's slices run four at a time (#2233), and one malformed finding no longer discards a critique (#2234).                                                                                                                                                                                                                                                                                 | Targeted revisions can reach the block a critic finding names; the r12 run after the 2026-11-14 credit measures the effect.                                                                                                                                                                                                                                                                                                                                   |
| 2026-11-05 | Admitted the Answer the career interview by voice sprint ([milestone 72](https://github.com/akoita/draft-loop/milestone/72), #2199–#2203): Whisper base in the browser, served from the Redakloop server, a microphone button on the answer, interview sessions in the record archive, and interviewer prompt `career-interview-v2`.                                                                                                                                                                                                                                  | Voice keeps audio on the device and costs nothing per answer. Voxtral is deferred until the browser model proves too slow.                                                                                                                                                                                                                                                                                                                                    |
| 2026-11-05 | Moved the guided career interview from Later to Next and built its text version ([milestone 71](https://github.com/akoita/draft-loop/milestone/71), #2174–#2179, #2188, #2189): topics proposed from the record, a coach-style interviewer checked against the [method guide](reference/career-interview-method.md), and confirmed summaries as `transcript` evidence. A capped [Sonnet walk](evaluation/career-interview-walk.md) cost US$0.035.                                                                                                                     | The owner asked for a user-facing feature each sprint (2026-11-04). It does not claim CV quality, so it does not wait for #1309; voice comes next.                                                                                                                                                                                                                                                                                                            |
| 2026-11-04 | Admitted the Protect self-hosted data and harden the API edge sprint ([milestone 70](https://github.com/akoita/draft-loop/milestone/70), #2144–#2146, #2148, #2169, #2170, #2172, #2173), with no paid model run: a clone's stack in its own Compose project, security headers pinned, request rate limits, owner token rotation and a token proof for the desktop.                                                                                                                                                                                                   | The server threat model has no open follow-up; no CV quality claim changes, and the #1309 exit still waits on #1307. Later sprints mix user-facing features with technical work.                                                                                                                                                                                                                                                                              |
| 2026-11-04 | Admitted the Agent channel ready to use sprint ([milestone 69](https://github.com/akoita/draft-loop/milestone/69), #2149–#2151, #2158–#2161), with no paid model run: agent tokens that reach only the work journal, a working review link, waiting notes on Home and the CLI on the PATH.                                                                                                                                                                                                                                                                            | Coding agents no longer hold the owner token; no CV quality claim changes, and the #1309 exit still waits on #1307.                                                                                                                                                                                                                                                                                                                                           |
| 2026-11-04 | Admitted the Harden what shipped sprint ([milestone 68](https://github.com/akoita/draft-loop/milestone/68), #2112, #2140–#2143), with no paid model run: the desktop acceptance beside a running server, the server threat model in two parts (closing #2135), a real Claude Code work journal walk and this roadmap review. The owner confirmed the Anthropic author and OpenAI critic as the default pair.                                                                                                                                                          | The server's known gaps are listed and filed before production; no CV quality claim changes, and the #1309 exit still waits on #1307.                                                                                                                                                                                                                                                                                                                         |
| 2026-11-04 | Published [v0.9.0](https://github.com/akoita/draft-loop/releases/tag/v0.9.0), the desktop client alpha, with [release evidence](releases/stage-evidence-v0.9.0.md) after release prep PR [#2111](https://github.com/akoita/draft-loop/pull/2111) and the release notes fix [#2113](https://github.com/akoita/draft-loop/pull/2113).                                                                                                                                                                                                                                   | The desktop is now a client of a Redakloop server and holds no engine or provider keys; v0.8 workspaces move with `draft-loop server import`. The release claims no CV quality result; the #1309 exit is scored by #1307.                                                                                                                                                                                                                                     |
| 2026-11-04 | Retired the v0.8 desktop with its own local engine ([milestone 67](https://github.com/akoita/draft-loop/milestone/67), #2117–#2119): the required `Installed app acceptance gate` now packages and checks the desktop client, the credential gate is removed, and `apps/desktop` left the repository.                                                                                                                                                                                                                                                                 | The desktop client is the only desktop app. v0.8 users move their work with `draft-loop server import`; local-first runs stay in the CLI.                                                                                                                                                                                                                                                                                                                     |
| 2026-11-03 | Admitted the release sprint (#2103–#2105): `draft-loop-server up` prints what to do next, the record archive holds the work journal, and the notes for `server-v0.14.0` cover the work journal and desktop client sprints. The sign-in mode part of #2079 waits for hosted sign-in.                                                                                                                                                                                                                                                                                   | Two merged sprints were not released, and staging runs with the owner token, so sign-in mode would add nothing usable yet. No paid run is needed.                                                                                                                                                                                                                                                                                                             |
| 2026-11-03 | Admitted the work journal sprint (#2018, #2019–#2025), planned and decided 2026-11-01: the agent channel's first tools `record_work` and `list_work`, with notes pending until the candidate approves them into a `work-journal` knowledge source, and an amendment to ADR 0011 D17 that makes `apps/mcp` a stdio HTTP client of the API served by the self-hosted stack. No model call is needed to build or test it.                                                                                                                                                | Coding agents can file evidence as work ships without writing CV claims. #1309 still waits on the 2026-11-14 credit, and this sprint needs no paid run, so it goes ahead of it. The CLI-only path without the self-hosted stack is not served.                                                                                                                                                                                                                |
| 2026-11-03 | Split the desktop import out of the local install sprint into its own sprint ([milestone 63](https://github.com/akoita/draft-loop/milestone/63), #2056, #2067–#2069). The import is a CLI command over the server's HTTP API, and the application import route is offered in owner-token mode only.                                                                                                                                                                                                                                                                   | The desktop has no backup button and its history spans many applications, so the import was larger than one issue. Going through the API keeps screening and quarantine on every imported file, and owner-token mode keeps imported history with the one person whose desktop it came from.                                                                                                                                                                   |
| 2026-11-03 | Admitted the local install sprint ([milestone 62](https://github.com/akoita/draft-loop/milestone/62), #2050–#2058): published server images, an install and backup script, a self-hosted CI job and desktop import (D12). The Keycloak sign-in profile is deferred until more than one person uses a self-hosted stack, and the desktop stays in maintenance mode without becoming a launcher.                                                                                                                                                                        | The stage does not move: #1309 waits on the next scored run after the 2026-11-14 credit. A desktop user gets a supported way to the server, so maintenance mode no longer strands their workspace.                                                                                                                                                                                                                                                            |
| 2026-11-02 | Widened the critic's omission check to every retrieved chunk, in slices of 32, and let every omission it finds block, at most twelve per round (`cli-critic-v10`, #2046). No model call was made; the next #1307 scoring run on G, after the 2026-11-14 credit, measures it at a $7 cap over two rounds.                                                                                                                                                                                                                                                              | The 2026-11-02 G run (v9) opened round 2 on three blocking omissions, but its check read only the 20 chunks the plan's themes cite and named one of the twelve accomplishments the draft left out; eight of them sat in uncited chunks, and a cap of three blocking per round could add at most six over two rounds where the bar needs seven. The stage does not move until #1307 scores the change.                                                         |
| 2026-11-01 | Cached the author's prefix for five minutes instead of an hour, with a one-token copy of a long in-flight request every 3.5 minutes keeping it alive (#2043); author profiles now record the five-minute cache-write rate. No model call was made beyond one sub-cent live check of the keep-alive on a synthetic prefix.                                                                                                                                                                                                                                             | On a one-round G run the author's one-hour write was $1.38 of $3.62; the five-minute write is about $0.86 and the keep-alive reads cost cents. A run's author calls land within minutes of each other, so the hour paid for time no run used.                                                                                                                                                                                                                 |
| 2026-11-01 | Sent each retrieved chunk to the models as id, run-local source alias, line range and text, keeping checksum, workspace id, rank and ordinal local (#2041), and corrected the Sonnet 5.5 cache-read price in the profile catalog. No model call was made; the next #1307 scoring run records the smaller cached prefixes.                                                                                                                                                                                                                                             | The 2026-11-01 Console notice reported a 16% cache hit rate; on a one-round G run the two one-hour cache writes were $2.00 of $3.62 and chunk metadata about a sixth of each prefix. A smaller prefix cuts every run's write cost; the author's five-minute lifetime with a keep-alive follows in its own issue.                                                                                                                                              |
| 2026-11-01 | Moved the omission review out of the critique into a separate check call before it (`cli-critic-v9`, #2039): the critic model compares the CV's text with the plan's theme chunks alone, and its answers are the blocking omission findings. No model call was made; the next #1307 scoring run on G measures it.                                                                                                                                                                                                                                                     | The 2026-11-01 G runs with v7 and v8 each reported one omission, as a warning, of 13 and 10 left out: a paragraph inside a 300k-token critique does not get a chunk-by-chunk comparison done, and round 2 never ran. The stage does not move until #1307 scores the change.                                                                                                                                                                                   |
| 2026-11-01 | Replaced the critic's one-pass omission review with a chunk-by-chunk one on the plan's theme chunks (`cli-critic-v8`, #2031) and shortened the model-facing draft (#2030). No model call was made; the next #1307 scoring run measures both.                                                                                                                                                                                                                                                                                                                          | The 2026-11-01 G run (v7) ended ready after one round at 21/34 recall: the critic reported 1 of 13 omissions, as a warning, although 10 of them sat in chunks the plan's themes cite. Its prompt was 345k tokens, mostly the draft's reference id lists, not the evidence.                                                                                                                                                                                    |
| 2026-11-01 | Added an omission review to the critic (`cli-critic-v7`, #2026): a supported, job-relevant accomplishment the draft leaves out is a blocking `coverage-omitted-accomplishment` finding, at most three blocking per critique, so the round revises instead of ending ready. No model call was made; the effect on recall is measured by the next #1307 scoring run.                                                                                                                                                                                                    | The 2026-10-30 G run ended ready after one round at 19/34 recall because nothing in the loop asked what the draft dropped; the plan narrows the draft to its themes and the critic checked only what the draft says and leads with. The stage does not move until #1307 scores the change.                                                                                                                                                                    |
| 2026-10-31 | Ran nine autonomous sprints on the owner's standing instruction, one PR each: critic prompt-cache sharing with cache tokens recorded per call (#1986), the Anthropic-only parity scores on F and G (#2002), legal pack drafts for lawyer review (#2003), the hosted budget route (#1993), the dependency audit (#2007), every stop reason worded in the run details, autopilot's conflict pause included (#1110, #2013), and the retrieved evidence each call saw recorded with an `evidence-usage` report and CLI command (#2010). No model call was made.           | The stage does not move: the #1309 exit is still scored by #1307 on the private references, and the G run (19/34 recall, US$3.59) predates the evidence references, so it cannot be diagnosed retroactively. The next paid run reads its cache tokens and its evidence usage from saved history, so a recall miss is traced to retrieval or to the author instead of being re-run blind.                                                                      |
| 2026-10-31 | Published [v0.8.0-alpha.5](https://github.com/akoita/draft-loop/releases/tag/v0.8.0-alpha.5) with [checkpoint evidence](releases/stage-evidence-v0.8.0-alpha.5.md) after release prep PR [#1999](https://github.com/akoita/draft-loop/pull/1999) and the live-gate fix [#2000](https://github.com/akoita/draft-loop/pull/2000).                                                                                                                                                                                                                                       | Installed desktops get Electron 44.10.0 with Node.js 24.22.1 and its October 2026 security fixes. The checkpoint claims no parity; the #1309 exit is scored by #1307.                                                                                                                                                                                                                                                                                         |
| 2026-10-30 | Added Interview preparation as a later stage (#1995) and gave freelance mission dossiers (#1996) and pull requests as evidence (#1997) their own rollups under Controlled expansion. Interview-loop measurement and claim checking needed no new work: the parity scoring and the reviewer already cover them.                                                                                                                                                                                                                                                        | The career record gets a second use without a new product. Nothing moves ahead of Local-first final (#1309); each rollup starts with a no-code test.                                                                                                                                                                                                                                                                                                          |
| 2026-10-28 | Admitted client-server sprint 1x: the candidate's review edits reach the approved and exported CV ([milestone 58](https://github.com/akoita/draft-loop/milestone/58), #1899–#1905, rollup #1876). Approval builds the next version from the latest edit of each block and runs the final checks on it; the critic does not review the edits.                                                                                                                                                                                                                          | The 0.8.0 re-walk found that edits in the review never reached the export, so a header filled in by hand still exported with placeholders. Header placeholders block approval again now that an edit can fix them.                                                                                                                                                                                                                                            |
| 2026-10-29 | Admitted client-server sprint 1z: the server on your own machine ([milestone 60](https://github.com/akoita/draft-loop/milestone/60), #1946–#1954). The same API, worker, page fetcher and web screen run on one machine with Docker Compose, the operator's own keys or a local model, and files on disk (ADR 0011, D5, D14, D15). A local model may write the CV, with a warning until one passes the evaluation gate.                                                                                                                                               | The owner put the desktop in maintenance mode on 2026-10-28 and still wants a full local option. The server already ran locally except for model calls, keys and blob storage. The sign-in tests wait on hosted Keycloak and the cost check on a paid run, so neither can start first.                                                                                                                                                                        |
| 2026-10-29 | Admitted client-server sprint 1y: one web flow ([milestone 59](https://github.com/akoita/draft-loop/milestone/59), #1935–#1938). The web's interim Workspace, Sources, Job brief and Run tabs go; the hosted-only controls move into the shared screens through optional host panels the desktop does not provide.                                                                                                                                                                                                                                                    | The owner could not follow the tabs, which repeated Home and kept a job brief no application used. With the desktop in maintenance mode, the web is the main screen.                                                                                                                                                                                                                                                                                          |
| 2026-10-28 | Let each role choose a reasoning level from the levels its model allows, on the desktop, the web and the CLI ([milestone 57](https://github.com/akoita/draft-loop/milestone/57), #1891–#1898). A changed level keeps the preset's name, as "Balanced · writer high", and credit rule v2 doubles a hosted run's base for `high`, `xhigh` or `max`.                                                                                                                                                                                                                     | The price and quality trade-off of a level can be as large as a model change, so the person chooses it and every run records it. No paid run measured a level's cost yet, so the cost scenario only notes a raised level.                                                                                                                                                                                                                                     |
| 2026-10-28 | Made GPT-6.1 Terra the Balanced reviewer in place of GPT-6.1 Sol (#1887). Standard keeps Sol.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Balanced runs get about 10% cheaper: Terra costs half of Sol and is listed for OpenAI EU data residency. Quality stays unvalidated, and no paid run was made for the change.                                                                                                                                                                                                                                                                                  |
| 2026-10-26 | Admitted client-server sprint 1t: follow-ups from the owner's re-walk ([milestone 53](https://github.com/akoita/draft-loop/milestone/53), #1806–#1808, #1794, #1775, and #1809–#1813 split from #1792 and #1793, rollup #1359).                                                                                                                                                                                                                                                                                                                                       | The re-walk passed, but a hosted run's relevance stayed near 5% because the worker has no embedding model, the web takes a job only as pasted text, and the review screen wastes wide screens and overflows phones.                                                                                                                                                                                                                                           |
| 2026-10-26 | Admitted client-server sprint 1s: fixes from the owner's staging walk ([milestone 52](https://github.com/akoita/draft-loop/milestone/52), #1782–#1791, rollup #1359), ahead of the validation tests.                                                                                                                                                                                                                                                                                                                                                                  | Walking staging as a new user, the owner hit a setup form unlike the desktop's, a Modern PDF that looked Classic, coverage errors for words the draft already covered and warnings repeated once per line. The validation tests would hit the same screens.                                                                                                                                                                                                   |
| 2026-10-25 | Admitted client-server sprint 1r: staging clean-up and web polish ([milestone 51](https://github.com/akoita/draft-loop/milestone/51), #1771–#1774, #1760, rollup #1359), ahead of the validation tests on staging.                                                                                                                                                                                                                                                                                                                                                    | The live run passed, but staging still holds old knowledge bases that no route could erase, and the walk found screens that hide what the person needs: a base they cannot name, ids in findings, blockers shown only after a refused approval and a profile generation that looks stuck.                                                                                                                                                                     |
| 2026-10-25 | Admitted client-server sprint 1q: hosted run recovery ([milestone 50](https://github.com/akoita/draft-loop/milestone/50), #1757–#1759, #1762–#1764, rollup #1359), then the sprint 1p live run again on staging (#1725).                                                                                                                                                                                                                                                                                                                                              | The live run on staging failed twice on provider errors that the hosted service neither explained nor retried, and the web offered a retry that could only fail. Proving approval and export live needs that recovery first.                                                                                                                                                                                                                                  |
| 2026-10-25 | Admitted client-server sprints 1o and 1p: the desktop's shared screens on the web (ADR 0011, D9; [milestone 48](https://github.com/akoita/draft-loop/milestone/48) and [milestone 49](https://github.com/akoita/draft-loop/milestone/49), rollup #1359), ahead of the validation tests on staging and of billing. Sprint 1o moves the screens into `packages/ui` and serves Home, New application, career evidence and the run start over the HTTP API; sprint 1p brings the career profile, the shared review, approval and export, and removes the web's own steps. | Walking staging as an end user showed the web screen far behind the desktop. Validation tests on a screen people will not use would measure the wrong thing, and one set of screens keeps the two versions from drifting apart.                                                                                                                                                                                                                               |
| 2026-10-24 | Admitted client-server sprint 1n, phase 2e: entitlements and credits ([milestone 47](https://github.com/akoita/draft-loop/milestone/47), rollup #1359). Plans are versioned data, and a credit ledger and run caps enforce them in sign-in mode.                                                                                                                                                                                                                                                                                                                      | D13 says services check entitlements, never plan names, so plans can change without code changes. The plan catalog v1 holds the D13 working defaults, and the prices still apply only once the cost check (#1597) passes. Billing stays out of the sprint.                                                                                                                                                                                                    |
| 2026-10-24 | Admitted client-server sprint 1m, phase 2d: the safety stack ([milestone 46](https://github.com/akoita/draft-loop/milestone/46), #1658–#1666 with the follow-ups #1615, #1616, #1636–#1638 and #1654, rollup #1359). Job posts and uploads are screened on the server, and flagged material is quarantined until an owner or admin releases it.                                                                                                                                                                                                                       | The phase 2 gate is a security review with a red-team pass on injection through job posts and uploads, and nothing screened untrusted content. Author and critic prompts stay unchanged, since D16 gates prompt changes on an evaluation run. Entitlements and credits still wait for the cost check (#1597).                                                                                                                                                 |
| 2026-10-24 | Admitted client-server sprint 1l, phase 2c: export and deletion ([milestone 45](https://github.com/akoita/draft-loop/milestone/45), #1640–#1647, rollup #1359). A record is exported as a [record archive v1](reference/record-archive.md), not as the ADR 0007 portable backup.                                                                                                                                                                                                                                                                                      | D7 promises that an organisation can export everything held about a candidate and delete it, objects included, before other users arrive. The ADR 0007 package holds one knowledge store without runs or consents, so converting to it moves to import (D12). Entitlements and credits still wait for the cost check (#1597).                                                                                                                                 |
| 2026-10-24 | Admitted client-server sprint 1k, phase 2b: candidate records and consent ([milestone 44](https://github.com/akoita/draft-loop/milestone/44), #1617–#1625, rollup #1359).                                                                                                                                                                                                                                                                                                                                                                                             | Organisations need per-candidate access before a coach can hold several candidates, and D7 requires recorded consent before material is stored or sent to a provider. Entitlements and credits wait for the cost check (#1597).                                                                                                                                                                                                                               |
| 2026-10-24 | Admitted client-server sprint 1j, phase 2a: sign-in and tenancy ([milestone 43](https://github.com/akoita/draft-loop/milestone/43), #1588–#1596, rollup #1359), starting with one Postgres pool serving many tenants (#1588). The phase 1 cost check finishes beside it.                                                                                                                                                                                                                                                                                              | Every phase 2 feature needs real tenants, and the database is already tenant-scoped, so the groundwork can start now. It admits no other user: staging keeps the owner token until Keycloak is hosted.                                                                                                                                                                                                                                                        |
| 2026-10-23 | Admitted client-server sprint 1i ([milestone 42](https://github.com/akoita/draft-loop/milestone/42)): refusing to review a brief without requirements (#1539), listing hosted briefs and runs (#1538), the writing policy (#1550) and sensitivity rules (#1551) through the API and the web screen (#1552), prompt caching on Claude calls (#1553), and the parity rules fixed before the gate run (#1554). The gate run itself is #1555.                                                                                                                             | A hosted run could not take the candidate's writing policy or sensitivity rules, so it was not comparable with the local parity runs, and no Claude call asked for caching, so it could not meet the US$3 cached-run condition (#1357). The parity rules are written down before any run.                                                                                                                                                                     |
| 2026-10-23 | Admitted client-server sprint 1h ([milestone 41](https://github.com/akoita/draft-loop/milestone/41)): sign-in and a typed client (#1529), the API serving the screen (#1530), workspace setup (#1531), sources (#1532), the job brief (#1533), runs (#1534), review (#1535), approval and export (#1536) in a browser, and a run taken from setup to a downloaded CV through the web client (#1537). Amended ADR 0011 D9.                                                                                                                                             | The owner needs a browser screen before the phase 1 parity run. A small screen built for the owner reaches the gate sooner than extracting the desktop's screens into a shared package, which moves to phase 2. The API serves the screen, so it needs no new infrastructure.                                                                                                                                                                                 |
| 2026-10-23 | Deployed `server-v0.1.0` to staging only. The staging smoke passed, and the owner held the production deploy.                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Staging is enough to build the web screen and the parity run against. Production stays on placeholder images until the owner asks for it; the images that passed staging are tagged for that deploy.                                                                                                                                                                                                                                                          |
| 2026-10-22 | Admitted client-server sprint 1g ([milestone 40](https://github.com/akoita/draft-loop/milestone/40)): the deployment decisions (#1516), Cloud SQL sign-in without a runtime password (#1517), a worker that drains the queue as a job (#1518), the API waking it on enqueue (#1519) and content-free logs (#1520). The infrastructure itself is built in the private infrastructure repository.                                                                                                                                                                       | The worker runs only when there is work, the API serves its Cloud Run address behind the owner token until sign-in arrives, and no runtime holds a database password. Fixed cost stays near US$50 a month for staging and production. A server tag needs the CI gate, and the staging smoke gates production.                                                                                                                                                 |
| 2026-10-22 | Admitted client-server sprint 1f ([milestone 39](https://github.com/akoita/draft-loop/milestone/39)): a run's review (#1499), finding decisions and edits (#1500), approving and stopping a run (#1501), revisions, pause and resume through the worker queue (#1502), export to the tenant's blob storage (#1503), export download (#1504) and smaller server images (#1505) through the API, and a run taken from setup to a downloaded CV through the API only (#1506).                                                                                            | A hosted run stopped at awaiting approval, so neither the web screen nor the parity run could use it. Review comes before infrastructure because a deployed service that cannot approve or export is not usable. The server prints PDFs with the built-in writer, not a browser engine, and downloads stream through the API so the owner token and the checksum check stay in one place. Infrastructure and deploy follow in sprint 1g, then the web screen. |
| 2026-10-22 | Admitted client-server sprint 1e ([milestone 38](https://github.com/akoita/draft-loop/milestone/38)): no provider keys in the API process (#1478), workspace setup (#1479), brief edits and versions (#1480), hosted source intake (#1481), knowledge bases (#1482), source uploads (#1483) and knowledge selection (#1484) through the API, and a run set up through the API only (#1485).                                                                                                                                                                           | The owner must set up a hosted run without database seeding. The API stores uploaded files without parsing them, because PDF and DOCX parsing belongs in workers (D11). The web screen moves to its own sprint on top of these routes, and the API image size to sprint 1f.                                                                                                                                                                                   |
| 2026-10-21 | Admitted client-server sprint 1d ([milestone 37](https://github.com/akoita/draft-loop/milestone/37)): the route of every provider call in run history (#1457), Claude on Vertex AI in a server-only model gateway package (#1458), a route policy with recorded, opt-in fallback (#1459), provider keys from Secret Manager (#1460), a deployment budget ceiling (#1461), run and tenant usage from the API (#1462), a shared idempotency store on Postgres (#1463), and the worker running through the gateway (#1464).                                              | Hosted runs need EU model endpoints, keys outside images and a spending limit before the owner uses the service. The direct Claude API fallback processes material outside the EU, so it is off unless a deployment turns it on. The API's setup, brief-edit and intake routes move to sprint 1e with the web screen that needs them.                                                                                                                         |
| 2026-10-21 | Re-sliced sprint 1c to fit one PR per issue: the knowledge store opener (#1440) and its Postgres store (#1452) split apart, and the hosted driver became #1447. The orchestrator keeps run state as key-value entries, so Postgres gained a tenant-scoped run-state table.                                                                                                                                                                                                                                                                                            | Each issue stays within the execution budget. The API has no workspace-setup, job-brief edit or intake routes yet, so the end-to-end smoke (#1444) seeds its workspace and knowledge in storage; those routes belong to a later sprint.                                                                                                                                                                                                                       |
| 2026-10-21 | Admitted client-server sprint 1c ([milestone 36](https://github.com/akoita/draft-loop/milestone/36)): the `apps/api` foundation (#1437), workspace settings behind a port with a Postgres implementation (#1438, #1439), a hosted application driver (#1440), the first `/v1` routes (#1441), a Postgres run queue (#1442), `apps/worker` (#1443), and both apps in the local Compose stack with an end-to-end offline run (#1444).                                                                                                                                   | The application driver still read each workspace's settings from files in its folder, which a stateless API cannot do, so the settings move behind a port before the routes call the application service. Uploading sources needs managed files on Cloud Storage and sandboxed ingestion, so it waits for a later sprint.                                                                                                                                     |
| 2026-10-21 | Admitted client-server sprint 1b ([milestone 35](https://github.com/akoita/draft-loop/milestone/35)): a shared blob conformance suite (#1422), a server-only Cloud Storage adapter tested against an emulator (#1423), and a local Docker Compose stack for Postgres and the emulator (#1424).                                                                                                                                                                                                                                                                        | Hosted exports and uploaded sources get a tenant-scoped, checksum-verified object store before the API and worker (sprint 1c) need one. Encryption keys stay with the infrastructure, outside this repository.                                                                                                                                                                                                                                                |
| 2026-10-21 | Published [v0.8.0-alpha.4](https://github.com/akoita/draft-loop/releases/tag/v0.8.0-alpha.4) with [checkpoint evidence](releases/stage-evidence-v0.8.0-alpha.4.md) after release prep PR [#1425](https://github.com/akoita/draft-loop/pull/1425).                                                                                                                                                                                                                                                                                                                     | The checkpoint ships the seven stages completed since alpha.3, including the simple guided workflow, and the CV quality work so far. It claims no parity; the #1309 exit is scored by #1307.                                                                                                                                                                                                                                                                  |
| 2026-10-20 | Accepted the proposed price levels and retention defaults as working defaults (ADR 0011 D13 and D7, #1357).                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Prices apply only once phase 1 measures a cached run at US$3 or less. A GDPR lawyer confirms retention before phase 2 admits other users.                                                                                                                                                                                                                                                                                                                     |
| 2026-10-17 | Chose Keycloak managed by Clever Cloud as the sign-in service for the hosted version, and named Scaleway as the European hosting exit with its switch criteria (ADR 0011 D14, #1357).                                                                                                                                                                                                                                                                                                                                                                                 | Google's Identity Platform is out because it processes accounts only in the US. Hosting stays on Google Cloud until Claude can be called with EU processing elsewhere.                                                                                                                                                                                                                                                                                        |
| 2026-10-17 | Added an agent channel to ADR 0011 (D17): Redakloop as an MCP server for Claude, Codex and other agents, first as a local stdio server, then over the hosted API (#1403). Corrected D9, which still called the desktop app frozen.                                                                                                                                                                                                                                                                                                                                    | Agents become one more client over the same application services. The host agent never writes CV claims itself, and exports still need approval in Redakloop.                                                                                                                                                                                                                                                                                                 |
| 2026-10-17 | Started client-server phase 1 (#1358) after phase 0 merged. The owner chose `europe-west1` and the cost per run was recorded (#1357). Amended ADR 0011: hosted retrieval stays Postgres-native (D11), the monorepo has explicit revisit criteria, and infrastructure lives in a private repository (D2).                                                                                                                                                                                                                                                              | The first phase 1 sprint is Postgres storage behind the phase 0 ports; the API, worker, model gateway, web screen and infrastructure follow as separately admitted sprints. No cloud identifiers enter this public repository.                                                                                                                                                                                                                                |
| 2026-10-17 | Accepted ADR 0011. Kept the local-first version as a product that can keep evolving in parallel with the client-server version, instead of freezing it (D15). Completed the ADR with entry points, pricing, retention, observability and per-service egress. Planned phase 0 (#1347) and opened rollups for the owner decisions (#1357) and phases 1–4 (#1358–#1361).                                                                                                                                                                                                 | Both versions ship from one repository and one CI gate, with independent releases (`v*` for the desktop, `server-v*` for the server). Shared-package changes must keep both clients green.                                                                                                                                                                                                                                                                    |

Older entries, from 2026-08-12 to 2026-10-16, are in the
[roadmap history](roadmap-history.md#older-change-log).

[adr-0007]: adr/0007-portable-candidate-knowledge-store.md
