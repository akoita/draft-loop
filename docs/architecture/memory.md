# Memory model

This page is for a developer or coding agent changing code that stores or
reads context for a run. It names every kind of memory Redakloop has, who
writes and reads it, and the rules every kind follows.

The catalog in code is
[`packages/domain/src/memory-model.ts`](../../packages/domain/src/memory-model.ts).
A test keeps the [table below](#memory-kinds) and the catalog in step, so
change both together.

## Contents

- [Rules](#rules)
- [Memory kinds](#memory-kinds)
- [Where each kind enters a run](#where-each-kind-enters-a-run)
- [Preferences learned from review](#preferences-learned-from-review)
- [Gaps and plan](#gaps-and-plan)

## Rules

- **Facts need a citation.** A candidate fact reaches a draft only with a
  reference to the evidence that supports it.
- **Learned items are never facts.** Anything Redakloop learns from use is a
  preference or a lesson. It can change how a draft is written, never what it
  claims.
- **The person sees and edits every long-term item.** Facts, writing policy
  and pending evidence all have a screen or command.
- **Content stays out of traces.** A kind that may quote candidate content
  stays out of diagnostics, retry feedback, logs and run events. Those carry
  codes, counts and ids only.

## Memory kinds

Lifetime is how long an item lives: one model call, one run, a workspace, or
the candidate's whole record. The writer is `system` (Redakloop or an agent),
`person`, or `person-confirmed` (proposed by the system, kept only after the
person approves).

<!-- memory-kinds:start -->

| Kind | Lifetime | Writer | Candidate content | Owning module |
| --- | --- | --- | --- | --- |
| `working-context` | call | system | yes | `packages/domain/src/context-snapshot-references.ts` |
| `run-revision` | run | system | yes | `packages/application/src/author-revision-memory.ts` |
| `candidate-direction` | run | person | yes | `packages/application/src/candidate-direction.ts` |
| `evidence-retrieval` | run | system | yes | `packages/application/src/candidate-knowledge-retrieval.ts` |
| `candidate-facts` | candidate | person-confirmed | yes | `packages/domain/src/canonical-candidate-profile.ts` |
| `pending-evidence` | candidate | system | yes | `packages/application/src/work-journal.ts` |
| `fact-suggestion` | candidate | person-confirmed | yes | `packages/domain/src/fact-suggestion.ts` |
| `writing-policy` | workspace | person | yes | `packages/application/src/writing-policy-file.ts` |
| `run-history` | workspace | system | yes | `packages/storage-postgres/src/run-history.ts` |

<!-- memory-kinds:end -->

What each kind holds:

- **`working-context`:** what one author or critic call receives, built from
  the run's pinned context snapshot. It is gone when the call ends.
- **`run-revision`:** the last rejected author proposal for a run and round,
  in process only. It is never persisted; after a restart, retries fall back
  to content-free feedback.
- **`candidate-direction`:** the person's own steering for one revision
  round. It is not evidence, so grounding review still applies.
- **`evidence-retrieval`:** the evidence chunks retrieved for a run, lexical
  by default and semantic when the workspace opts in.
- **`candidate-facts`:** the reviewed career profile with citations, drawn
  from the knowledge base ([candidate evidence](candidate-evidence.md#candidate-knowledge-base)).
- **`pending-evidence`:** work journal notes from an agent, waiting in
  an inbox until the person approves them as evidence. Confirmed career
  interview topics take the same path.
- **`fact-suggestion`:** a proposed change to one profile fact (add, correct,
  retire, set usage or confirm), quoting who said it and where. Only a
  person's acceptance changes the profile, and the dedupe key stops a
  rejected suggestion from coming back. Accepting writes a dated
  candidate-statement source with the quotes and saves one profile version
  citing it, without a model call; a reviewed profile stays reviewed. The
  version's evidence selection takes in that source
  (`accepted-profile-changes.ts`), and the accomplishment list is carried to it
  unless the change touches a fact an entry rests on
  (`accomplishment-ledger-carry.ts`). A
  suggestion whose fact changed first becomes stale. The Career profile page
  offers them. An approval edit that changes a number, date or name is
  matched to the fact it contradicts by a word diff, with no model call
  (`fact-suggestion-edit.ts`), and approving the run files them against the
  run's pinned profile version.
- **`writing-policy`:** forbidden terms, section order and style preferences.
  Each run pins and enforces one version.
- **`run-history`:** runs, rounds, findings, decisions and artifact versions,
  kept for review, comparison and the record archive. Its events and
  diagnostics are content-free.

[Candidate evidence](candidate-evidence.md) and
[drafting and review](drafting-and-review.md) describe the contracts behind
these kinds.

## Where each kind enters a run

```mermaid
flowchart LR
  pending["pending-evidence"] -->|person approves| facts["candidate-facts"]
  suggestion["fact-suggestion"] -->|person accepts| facts
  facts --> retrieval["evidence-retrieval"]
  policy["writing-policy"] --> snapshot["Run context snapshot"]
  retrieval --> snapshot
  snapshot --> working["working-context<br/>(one call)"]
  direction["candidate-direction"] --> working
  revision["run-revision"] --> working
  working --> history["run-history"]
```

## Preferences learned from review

Review choices become suggestions, and only an accepted suggestion changes
the writing policy. Suggestions appear under Workspace settings on Home, on
the web and the desktop client, and through the API and CLI. See
[suggested preferences](../reference/cli-and-desktop.md#suggested-preferences).

```mermaid
flowchart LR
  history["run-history<br/>(review choices)"] --> signals["Review signals<br/>(#2251)"]
  signals --> finder["Pattern finder<br/>(#2252)"]
  finder --> card["Suggestion with its reason<br/>(#2253)"]
  card -->|accept| policy["New writing-policy version"]
  card -->|dismiss| never["Never offered again"]
```

## Gaps and plan

The [agent memory rollup](https://github.com/akoita/draft-loop/issues/2248)
holds the ordered issues. In short:

- The critic never learns its false positives (#2254).
- The agent channel cannot search career evidence (#2255, deferred).
- What a run or review learns about the candidate never reaches the career
  profile; suggested profile updates are planned (#3065).
- Past approved drafts are never recalled as examples; this waits for the
  quality gate (#1309).
