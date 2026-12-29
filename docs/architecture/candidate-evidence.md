# Candidate evidence architecture

This page is the reference for how candidate material and job context become
bounded, reviewable evidence for a run. It covers opportunity briefs, writing
policies, the candidate knowledge base (CKB), canonical candidate
profiles, and retrieval in runs. It is written for a developer or coding agent
changing `packages/ingestion`, `evidence`, `storage` or `application`.

Use the [architecture overview](overview.md) for the system map. Related pages:

- [Drafting and review](drafting-and-review.md): the author, the critic and
  artifact quality
- [Memory model](memory.md): every kind of memory a run uses and its rules
- [Runtime and trust](runtime-and-trust.md): workflow, adapters, providers and
  exports
- [CLI and desktop reference](../reference/cli-and-desktop.md): user commands
- [Storage and tenancy](storage-and-tenancy.md): where all of this is stored

```mermaid
flowchart LR
  job["Job post, page or file"] --> brief["Opportunity brief<br/>draft → reviewed"]
  files["Career files and text"] --> ckb[("Knowledge base<br/>sources and versions")]
  ckb --> sel["Selection snapshot<br/>path-free"]
  sel --> profile["Candidate profile<br/>draft → reviewed"]
  policy["Writing policy<br/>versions"] --> ctx
  brief --> ctx["Immutable run context"]
  sel --> ctx
  profile --> ctx
  ctx --> run(["Author and critic"])
```

Four rules hold across every part of this page:

- **Immutable versions.** Briefs, policies, source versions and profiles are
  append-only, checksummed versions. An edit creates a new version.
- **Exact pins.** A run pins exact reviewed versions in its immutable context,
  and resume cannot swap them.
- **Path-free outside storage.** Storage locations, URLs and origins never reach provider requests, run history, diagnostics or the
  screens.
- **Approval to send.** Sending any of this to a provider needs the explicit
  provider-data approval.

## Opportunity brief contract

A **brief** is a provider-independent, versioned record of the job: role,
employer, responsibilities, requirements, priorities and candidate
instructions. Every field cites its source.

| Source kind                                       | May support                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------------- |
| Job posting, social announcement, company context | Opportunity facts (role, employer, location, requirements, priorities) |
| Candidate instructions                            | Only the instruction fields, never opportunity facts                   |

Opportunity requirements are employer context, never candidate facts. Each
source records its provenance: approved URL, local file, pasted content or
direct input.

A brief may also hold a **job reading**, the whole posting understood, not only
its lists. Extraction prompt `opportunity-extraction-v5` fills it in a second
call after the brief, because one schema for both is too large for the
provider's strict output mode.

- **Sentences.** Each posting sentence, verbatim, with one class:
  responsibility, must-have, nice-to-have, context or not a requirement.
- **Role aspects.** Mission, seniority, scope and domain, each quoted from a
  source or marked as an inference citing the sentences it reads.
- **Requirement reasons.** A quote that justifies each requirement's priority.
- **Implied expectations.** Inferences that guide the CV but never count
  toward coverage.

The schema refuses references to sources, requirements or sentences the brief
does not hold.

How v5 fills it:

1. The application splits each job posting into sentences, without a model,
   and sends them numbered with the sources and the brief's requirements.
2. The model answers with a class per sentence number, so it never repeats or
   misquotes the posting.
3. Quotes are verified against the sources. A misquoted aspect becomes an
   inference from the sentences it cites.
4. A reading that leaves any sentence without exactly one class, or has no
   mission, is dropped. The brief keeps its other fields and gets an
   acknowledged warning, so review is never blocked.
5. A failed reading call keeps the brief as the first call made it.
6. Editing the requirements drops reasons for the ones removed.

### Intake

- **Allowed inputs.** Intake accepts approved HTTPS URLs, selected local files,
  pasted content and direct candidate instructions. The existing ingestion
  controls remain authoritative.
- **What is kept.** Captured sources keep checksums. The draft holds bounded
  structured fields, provenance metadata and checksums, never raw source content
  or host paths.
- **Failures stay visible.** Failed or inaccessible sources keep a visible
  status and issue, without a fabricated checksum. Duplicate captured bytes stay
  visible for review.
- **No refetching.** Reload never refetches URLs or files.

### Review and versions

- **Draft issues.** A draft may hold inaccessible, unsupported, failed,
  partial, stale, duplicate or contradictory source issues.
- **Reviewed.** A reviewed brief needs the minimum structured fields and no
  open issue. Acknowledged limitations stay visible, and human-authored order is
  preserved.
- **Edits.** Editing a reviewed brief creates a new draft, never a change to
  the reviewed value. Edits and reviews apply only to an explicitly expected
  latest version.
- **Storage.** Versions live in the workspace's history, under a workspace-scoped composite identity. Canonical checksums,
  immediate-parent checks and immutable update and delete guards protect them.
  Identical writes are idempotent, and there is no mutable current pointer.
- **Audit.** Events keep only an opaque brief identity, version, status and
  checksum.

### Extraction

Extraction uses the configured author model through the Anthropic, OpenAI or
local adapter, with the same data approval as drafting.

- **What crosses.** Only sanitized source records cross the boundary: IDs,
  classifications, statuses, media types, checksums and text. Candidate inputs,
  URLs, paths and provenance stay local.
- **Untrusted text.** Source text is treated as data. Tools and research are
  unavailable.
- **Checked output.** Output is schema- and citation-checked before the
  application creates IDs. A failure becomes a fixed, content-free draft issue.
- **Adapters.** The CLI accepts runtime-only JSON manifests. The hosted API takes
  job text, an approved URL or an uploaded file (see
  [hosted service](hosted-service.md#job-applications)).

### Binding to a run

A new run may select one exact reviewed brief ID and version.

- **Verified.** The application verifies the stored checksum, and derives the
  opportunity context only from that record.
- **Recorded.** It persists an ID, version and checksum reference in the run
  context.
- **Fixed.** Resume reuses that snapshot and cannot select another version.

## Writing policy enforcement

A **writing policy** is the candidate's style guidance, stored as
immutable, checksum-addressed versions in the workspace's history.

- **Activate** appends a Markdown or text file and makes it the default for
  future runs.
- **Import** appends a version without changing the default.
- **Managed files.** Existing managed files are migrated lazily. A direct change
  to a managed file is versioned before the next run, never silently
  overwritten.

| Directive                        | Enforced by                          | Notes                                                                     |
| -------------------------------- | ------------------------------------ | ------------------------------------------------------------------------- |
| Forbidden terms and punctuation  | `packages/validation`, deterministic | Includes the anti-formulaic defaults, which can be disabled in the policy |
| Section order                    | `packages/validation`, deterministic | Reports stable, content-free section and block locations                  |
| Tone, spelling locale, verbosity | Advisory model context               | Locale is not a spell checker                                             |
| Page target (one or two pages)   | Advisory model context               | Not a rendering profile, and rendering QA checks the document separately  |
| Emphasis areas                   | Advisory model context               | Never authorizes new facts                                                |

- **Validation.** It runs in artifact section and block order, during normal
  draft validation, before independent critique.
- **Findings.** Each finding carries a stable rule identity and a content-free
  block location. Messages never copy the forbidden term, the matched text,
  paths or surrounding content.
- **Old snapshots.** Older content-only snapshots stay readable.
- **Per-opportunity override.** A reviewed opportunity may select one imported
  version as a complete override. The run records base and override checksums,
  both author and critic get the effective policy, and the workspace's active
  policy is unchanged.
- **Reading content.** Projections show version and lineage metadata. The exact
  content needs an explicit local content-read action.

## Candidate Knowledge Base

### Workspace versus knowledge base

|          | Application workspace                                                                         | Knowledge base                                                   |
| -------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Holds    | Opportunity context, run snapshots, review decisions, artifacts, exports, application history | Reusable candidate material: sources, versions and their bytes   |
| Storage  | Postgres, with exports in blob storage                                                        | Postgres records, with source bytes in blob storage              |
| Identity | Workspace id                                                                                  | An opaque id, bound to one candidate record                      |

A workspace never reads a knowledge base implicitly. Its manifest binds the
selected ones by store reference and pinned store and knowledge base ids.

- **Revalidated per run.** Before each new run, the application checks
  identity and readiness, and embeds a fresh path-free selection snapshot in the
  run context. Existing runs keep the snapshot they recorded.
- **Checked before sending.** Before a provider-capable start, resume or
  revision, the application compares the current binding's complete entries
  with that record. Missing, unready or changed evidence fails with a path-free
  review-required error, before any provider call or state change.

### Source and version model

A **source** has a stable logical id in its knowledge base, a kind and a label.
Each **version** is immutable and ordered, recording SHA-256, media type, byte
size, creation time and parent lineage.

- **Checksums** are integrity metadata and a duplicate signal, not identity.
  A run reads a version's bytes only when they match its checksum and size.
- **Files.** Regular files of at most 20 MiB, in five media types: plain text,
  Markdown, HTML, PDF and DOCX. Extraction must pass before anything is saved.
- **Pasted text.** The Career evidence screen has a Paste text box. It
  uploads the text as one plain-text file named `<title>.pasted.txt`, through
  the same route as a picked file; the file list tags it "Pasted text". Screening, quarantine, consent and duplicate checks
  are therefore the same.
- **New versions.** A changed append creates the next parent-linked version.

**PDF text.** Extraction walks the page tree and decodes each text run with the
ToUnicode map of the font that run selects. That includes fonts in Form XObjects
and object streams, because subset fonts reuse glyph codes and one document-wide
map would garble multi-font PDFs.

- **Line joining.** Adjacent fragments on one line are joined using
  text-position operators, which keeps browser-generated PDFs readable.
- **No page tree.** Files without a readable page tree fall back to scanning
  every stream.
- **Saved job text** keeps its earlier extraction until the job document is
  replaced or imported again.

### Readiness

Readiness is a read projection of one knowledge base. Indexing and selection
read it instead of the source tables.

- **Per source.** It shows the latest version identity, `ready` or `blocked`,
  the reasons, and a revision that changes when eligibility changes.
- **Blocked.** A source is blocked when its knowledge base is archived or when
  the service does not hold its latest version's bytes.
- **Excluded.** Labels, locations, URLs, checksums, media types, sizes and
  bytes.

### Selection snapshot contract

A selection produces an immutable, schema-versioned snapshot. It holds the
store ID, the CKB ID, the exact selected source and version IDs, and each
source's lifecycle revision.

- **Combining.** One knowledge base needs no extra approval. More than one
  needs an explicit approval before any is opened.
- **Fail closed.** Archived, empty or blocked knowledge bases are refused.
- **Canonical.** Entries and sources are sorted lexically. The snapshot
  excludes roots, labels, paths, filenames, URLs, hashes, checksums, media types,
  sizes and content.
- **Compatible.** It embeds in a run context without breaking older contexts
  that lack the field.
- **Not an authorization.** The snapshot does not authorize provider
  transmission or prove index freshness.

### Canonical candidate profile contract

A **canonical profile** is an immutable, provider-independent set of facts about
the candidate. It binds an exact path-free CKB selection, and keeps the legacy
profile identity for older contexts.

- **Fact categories.** Identity, contact, employment and dates, achievements,
  projects, skills, certifications, education, languages and approved links.
- **Citations.** Every fact cites an exact store, CKB, source and version, and
  needs candidate-provided provenance. Public corroboration is optional.
- **Issues, not choices.** Conflicts, possible duplicates and omissions stay
  explicit issues, and every issue must be handled before review.
- **Schema checks.** The strict schema enforces lineage, review timestamps,
  source membership, bounded collections, stable IDs, canonical order, deep
  immutability and path-free JSON round trips.

**History.** Profiles live in the workspace's append-only history, with canonical checksums, parent lineage, monotonic timestamps,
immutable triggers, strict reload and content-free audit events. Edits are
optimistic. A reviewed version is created only after the review blockers pass.

**Derivation.**

1. **Read.** CKB storage returns fresh bytes and safe version metadata after a
   one-handle size, checksum and identity check. It never exposes the managed
   path.
2. **Revalidate.** The application checks the lifecycle snapshot after
   normalization, and again after extraction, before saving.
3. **Send.** With explicit provider-data approval, it sends only bounded
   normalized text, media types, checksums and opaque source IDs, through a
   strict extraction port. The adapter uses the workspace's author model over an
   API key, a user session or a local transport. Its system prompt treats the
   text as untrusted. One operation has a cap on its calls and characters. A
   larger set is read in up to three operations, so no file is left out
   (`canonical-profile-extraction-batches.ts`). Beyond that the derivation is
   refused before any call.
4. **Ask again.** After each call, the application finds the sentences of its
   text that no fact quotes, without a model
   (`canonical-profile-extraction-uncovered.ts`). When they hold 120 characters
   or more in all, one follow-up call asks for the facts of those sentences
   alone, each sentence as an entry of its own (#4022). It only adds facts: a
   failed follow-up keeps the first answer.
5. **Check.** Every proposed fact needs an evidence quote that occurs in its
   cited source and contains the value. Matching ignores Markdown and
   typographic punctuation, never wording. The quote is checked locally and not
   saved.
6. **Build.** The application maps citations to exact versions, generates
   deterministic IDs, and keeps conflicting and duplicate facts. Local conflicts
   apply only to known single-valued fields such as title or start date. It adds
   visible category omissions and appends the draft.

- **What the model cannot choose.** It cannot choose persisted IDs, provenance
  kinds, review state, severity or messages.
- **Weak issues.** A proposed conflict or duplicate that names fewer than two
  distinct facts is dropped, and its facts are kept.
- **Adapters.** The CLI and the hosted API expose the same derive, get, edit,
  review and list operations. No command accepts a store root, and only
  derivation needs the transmission approval. The shared profile screen edits
  only fact values and issue statuses, and keeps provenance.

**Binding to a run.** A new run may select one exact reviewed version.

- **Checked.** The driver verifies its checksum, and requires the knowledge
  bases it was read from to still be selected (`run-profile-binding.ts`). It
  then records the ID, version and checksum.
- **Behind the documents.** Files added, replaced or removed since the review do
  not refuse the profile. The run reads the documents as they are, uses a fact
  only while the file version it cites is among them, and skips the
  accomplishment selection. The run estimate counts what changed, so the start
  dialog and `estimate_run` can say so.
- **Fixed.** Resume accepts no replacement, so later edits cannot change an
  existing run.
- **Lifecycle changes** keep profile and run history. The same selection check
  blocks a stale draft from review.

**Fact-first evidence.** A run with a pinned profile retrieves evidence facts
first (`run-profile-fact-retrieval.ts`, `profile-fact-evidence.ts`).

| Step        | What happens                                                                                                                                                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verify      | At start and resume, the exact version is loaded and its checksum checked. A missing or changed version fails the run before any evidence is sent.                                                                                                                                        |
| Build items | Each fact whose quote occurs verbatim in its cited, pinned, non-withheld source becomes one evidence item. It carries the source id, the quote's line range, and the value with its quote, so author citations resolve to the source.                                                     |
| Select      | Facts are ranked by keywords. Up to 8 facts (two fifths of the 20-item limit) are added beside the usual chunks, for at most 28 items. Reserved contact, chronology and priority chunks keep their slots, and a chunk repeating a selected quote is skipped.              |
| Trace       | Each selection appends a content-free origin trace (`retrieval-origin-trace.ts`) beside the v1 retrieval trace. It holds the profile ID, version and checksum, the ranking mode, a query checksum, and each item's opaque ID, source ID and origin (`profile-fact` or `knowledge-chunk`). |

A full-source run already sends every eligible chunk and is unchanged, as is a
run without a profile.

### Accomplishment ledger contract

An **accomplishment ledger** lists every accomplishment one reviewed profile
version supports, so later steps choose from all of them, not from what a
retrieval happened to return. The contract is
`packages/schemas/src/accomplishment-ledger.ts`. `GET
/v1/workspaces/{id}/profiles/{profileId}/ledger` reads it on the hosted
service, and the Career profile screen shows it.

**From the facts** (`accomplishment-ledger-from-facts.ts`) lists a reviewed
version's work with no model call. An achievement, or a project's contribution or
result, becomes one entry of its job or project unless an entry there already
holds half its words. Up to three of a project's features or descriptions stand
in only when nothing else is listed for it. The entry quotes the fact's passage
when that passage holds each of its numbers, claims no part beyond an inferred
"contributed", and states no outcome of its own.

**Storage** (`packages/storage/src/accomplishment-ledgers.ts`) keeps each
ledger version once, keyed by ledger id and version, with one built version
per profile version: in memory for tests, and in Postgres table
`accomplishment_ledger_versions` for the hosted service. A ledger is stale
when its profile has a newer version (`accomplishmentLedgerIsStale`); nothing
is rewritten. Erasing a record or an organisation removes its ledgers, and the
record archive includes them.

**Following the profile** (`accomplishment-ledger-follow.ts`) brings the newest
ledger to a newer reviewed version: when the person reviews it or accepts a
suggestion, when a repository read saves facts, when the ledger is read, and
when a run's selection pins it. `accomplishment-ledger-move.ts` keeps a role or
project whose id stands and matches the others by the source passages both
readings quote. An entry without a subject, source or basis there is left out,
and so is one that states a corrected or removed fact, unless the candidate
corrected or marked it. The facts no entry carries are then added.

**Corrections** (`accomplishment-ledger-corrections.ts`) save the next version
of the same profile version, naming its `parentVersion`. A corrected field
holds the candidate's own words with basis `stated`; an entry can be marked
wrong or given a usage level (CV, interview only, never say) and stays on
record. Reads return the newest version, and agents never see an entry marked
wrong or never-say. The Career profile screen saves them through
`POST .../ledger/corrections`, naming the version they correct.

**Derivation** (`accomplishment-ledger-derivation.ts`) is the earlier way to
build a ledger; no route queues it, and only `pnpm eval:ledger` runs it. It makes a first model
call per subject, metered as `ledger-derivation`. A subject whose call lists
three entries or more is asked again, up to three calls, each shown what is
already listed: a role that holds several projects gets a short first answer
from long sources (#3710). A follow-up call also names the subject's achievement
and project facts no listed entry carries (#4023,
`accomplishment-ledger-unlisted-facts.ts`); such a fact earns a short list one more call. An entry of a
follow-up call that only rewords one of the subject's entries is left out
(`accomplishment-ledger-repeats.ts`), and a CV run reads one entry per
accomplishment from a list that already holds repeats (#4026). A project with no role or employer is labelled
by its own description (achievements alone, by what their facts are about), and the prompt treats it as work the candidate carried
out. An **extension** of an existing ledger keeps its entries and ids and is
stored as a version that corrects it. It makes a first call for each subject
that holds no entry, and follow-up calls for each subject with a fact no entry
carries. Other subjects get follow-up calls only while the ledger is under half
full. A full ledger (1,000 entries) is returned without a call. A call that lists nothing names why from a fixed set (no work in the sources, not the
candidate's work, subject unclear, all already listed), and the worker's
`ledger build finished` line counts empty subjects per reason, never which
subject (#3734). Anthropic thinking is off: left
on, the economy model spent its whole output budget thinking. Every call
repeats the subjects, facts and sources, so they lead the input as a cached
prefix: the first call writes it and later calls read it back (#3626).

1. The app numbers the profile's subjects, placed facts and pinned sources
   and sends them; the model answers with numbers, never ids. Each entry's
   fields are one repeated shape, which keeps the provider's grammar small.
2. A quoted field must quote its source and hold no number its quote lacks.
3. A failed action or part becomes an inference over the entry's role facts.
   A failed optional field with a number is dropped; without one it becomes
   an inference only when it names what it reads from.
4. Entries without a known subject and patterns over fewer than two kept
   entries are dropped. The result passes `checkAccomplishmentLedger`.

Patterns come from one subject's call, so a progression across roles is not
found yet.

| Part    | What it holds                                                                                                                                        |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile | The profile id, version and checksum it was built from. A new profile version makes it stale.                                                        |
| Entry   | Subject (one employment or project) and role facts, action, part (owned, led, contributed), scale, outcome, why it mattered, skills, proof strength. |
| Field   | Quoted (the evidence's words and the exact source version) or inferred (the entries and facts it reads from).                                        |
| Pattern | A through-line or a progression over at least two entries; always an inference.                                                                      |

`checkAccomplishmentLedger` in `packages/application` refuses a ledger that
cites a subject or fact the profile lacks, quotes words its source does not
hold, or gives a quoted value a number its quote lacks.

### Retrieval from the knowledge base

**Exact-version lexical retrieval.**

- **Index.** Each knowledge base has a replaceable keyword (BM25) index of its
  pinned versions.
- **Per run.** The application revalidates the selection, synchronizes or
  rebuilds each selected scope, queries the selected stores, and fuses
  multi-CKB results deterministically.
- **What crosses.** Provider-facing results carry only bounded text and opaque
  chunk IDs, and workspace history keeps content-free traces.
- **Fail closed.** A stale, unavailable or mismatched selection never silently
  becomes empty context.
- **Invalidation.** Index rows can be invalidated when versions are deleted,
  while historical traces stay in run history.

**The requirement-evidence map**, on by default. Beside its other work, a
run maps each job requirement to its best evidence with a local embedding
model, then keywords. A run over its budget or cost cap adds the map's picks
instead of shared-word picks. A local cross-encoder can rerank the map. See
[Requirement-evidence map](drafting-and-review.md#requirement-evidence-map).

## Retrieval in runs

Runs read the selected knowledge base, and only that.

[ADR 0008](../adr/0008-ckb-scoped-lexical-retrieval.md) defines the design:

- each knowledge base has its replaceable exact-version lexical index
- the application fans out only across the workspace's explicit selection
- content-free retrieval traces are kept in workspace history

Retrieval sits behind a provider-independent port.

| Bound                 | Rule                                                                                                                                                                                                                                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Long queries          | A query over the storage limit is cut to its first 48 normalized, distinct, non-stopword terms, the same as storage. The job text in the run context and author input is unchanged. If the terms still exceed the limit, retrieval stops with a bounds error.                                                                                         |
| Experience chronology | A saturated date probe triggers a scan of the exact source versions in the recorded snapshot. Sources are verified and normalized locally, and dated headings are selected, without reading origins. The scan is limited to 512 KiB of text, and fails closed when it is exceeded or the headings cannot fit the 20-item and 128-KiB provider bounds. |

What the author and critic receive depends on the workspace's
[evidence mode](../reference/cli-and-desktop.md#evidence-mode), which is
full source by default.
