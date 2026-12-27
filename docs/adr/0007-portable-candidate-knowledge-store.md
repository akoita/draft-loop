# ADR 0007: Keep candidate knowledge in a portable local store

- Status: Superseded by [ADR 0011](0011-client-server-version.md). The portable
  local store was removed on 2026-12-27; knowledge bases live in the server's
  Postgres and blob storage. Its source, version and selection rules still hold
- Date: 2026-08-21
- Decision owners: Redakloop maintainers

## Context

Redakloop's application workspace contains evidence and retrieval data for one
job application. That is the right lifecycle for opportunity context, run
history, review decisions, and exports, but it is not durable candidate memory.
Copying that workspace between applications would make source identity,
freshness, deletion, and retrieval scope ambiguous.

The product therefore needs two local persistence boundaries:

1. an application workspace for one opportunity and its run history; and
2. a Candidate Knowledge Base (CKB) for reusable candidate material,
   independently of any application.

The CKB component establishes durable identity, immutable source/version
metadata, managed raw bytes, and narrowly approved local operations. Explicit
workspace selection is connected to immutable run context, while retrieval,
provider use, and complete lifecycle enforcement remain outside application
runs.

## Decision

### Identity and boundaries

The CKB is a separate local SQLite store at a user-selected path. Its record
contains a schema version, logical UUID, and creation timestamp. The UUID—not
the filesystem path—is the durable store identity, so a user can relocate the
store without changing its identity. Open, copy, conflict, and restore rules
remain future policy; a UUID alone does not decide which copy is current.

The workspace remains separate. Its manifest, opportunity inputs, run
snapshots, review decisions, artifacts, exports, and SQLite history do not move
into the CKB. An explicit local binding records runtime store roots with pinned
logical store/CKB IDs. Each new run reopens and validates those stores, then
records a fresh immutable CKB/source-version selection snapshot. Existing runs
retain their original snapshot.

### Source and version model

A source has a stable logical ID scoped to one CKB, a `file` or `url` kind, and
a local display label. Each immutable, ordered version records:

- SHA-256 checksum, media type, byte size, creation time, and parent version;
- exact managed bytes under an opaque ID-derived name; and
- source identity that remains stable when a version or basename changes.

Checksums are integrity metadata and a possible duplicate signal, not source
identity. A read-only duplicate projection groups latest versions within one
CKB only when checksum, media type, and byte size all match. It returns
deterministically ordered source/version IDs and no checksum, path, label, URL,
content, or derived group identifier. The projection is recomputed and never
merges, removes, or prefers evidence.

Retirement is a separate immutable lifecycle fact. An explicit operation adds
the bounded reason `user-requested` for one active source. Retirement is
idempotent, blocks later version, rebind, and refresh-observation writes, and
preserves metadata, bytes, bindings, observations, and journal evidence. It is
not physical deletion, index cleanup, or reactivation; no reactivation operation
is defined by this decision.

Selection snapshots omit retired sources, and still fail on any other blocked
source or when no ready source remains.

A read-only lifecycle-readiness projection evaluates one CKB from one
consistent persisted snapshot. It returns only CKB, source, and latest-version
identities; bounded `ready`/`blocked` state and reasons; safe lifecycle
timestamps; and structured version, observation, retirement, and current
directory revision evidence. Fresh explicitly imported sources need no later
observation to be ready. Retired sources, archived CKBs, unmanaged latest
versions, unbound managed files, conflicted directory origins, and stale,
changed, missing, inaccessible, or unbound observations are blocked. This is
not a live origin check, index-freshness claim, or time-based freshness policy.

An explicit selection snapshot is a separate schema-versioned product record.
It contains a capture timestamp and deterministic entries for portable store
ID, CKB ID, exact selected source/version IDs, and the safe structured lifecycle
revision that justified each selection. More than one selected CKB requires an
explicit combination approval before any store is opened. Archived, empty, or
blocked CKBs are rejected. The snapshot excludes store roots, labels, paths,
filenames, URLs, hashes, checksums, media types, sizes, and content. Older
context snapshots remain valid without this optional record.

This contract records selection evidence only. Workspace roots remain in the
sensitive local manifest and are excluded from descriptors, snapshots, run
history, diagnostics, and provider requests. The contract does not authorize
provider transmission, assert an index version, or atomically coordinate
separate CKB stores. At provider-capable operation boundaries, the application
compares the recorded structured revisions with current lifecycle readiness.
Start, resume, and revision revalidate the current local binding and require its
canonical entries to equal the run's immutable selection, ignoring only the new
capture timestamp. Drift fails before provider execution or run mutation. This
is not a cross-store transaction or writer lock; a same-user writer can still
change a store after the final check.

### Approved local file and URL intake

Adding one local file is the approval boundary for that file. Intake accepts a
regular file of at most 20 MiB in exactly five supported media types: plain
text, Markdown, HTML, PDF, and DOCX. Extraction, content-quality, stable-file,
and managed-copy checks must succeed before any raw bytes or metadata are
persisted. A changed manual append creates the next immutable parent-linked
version; bytes identical to the current version are a no-op that does not
advance version time or imply freshness. A manual append path exists only for
that operation and never changes an existing origin binding.

Adding one URL is the approval boundary for that network fetch. It reuses the
existing controlled HTTPS ingestion boundary: no credentials or fragments,
public-address resolution, manual redirects, bounded timeout and response size,
supported text content, extraction-size, and usable-text checks. A successful
operation stores the exact fetched response bytes, not only normalized text.
The approved original URL, validated final redirect, fetch time, and bounded
URL kind are immutable sensitive provenance for that version. They are excluded
from generic manifests, descriptors, journals, inventory, diagnostics, errors,
and provider requests. Re-adding a URL creates a separate source; the duplicate
projection remains only a signal.

URL refresh is a separate explicit approval for one later fetch of the stored
original URL. It rejects an archived, mismatched, non-URL, or retired source
before network access and repeats the intake checks. Changed response bytes
become a parent-linked version with new redirect provenance. Identical bytes,
including redirect-only drift, are a current no-op and do not add provenance or
advance a refresh-success time. A valid approved fetch or extraction failure
records only a URL-free `inaccessible` observation. These records describe an
explicit attempt, not background or time-based freshness.

### Origins and refresh

A successful managed file create remembers the canonical path from its verified
capture in a sensitive local-only origin-binding table. Existing sources from
before that binding have no origin. The binding is copied with the database but
is not portable continuity: it may become stale when the store or origin moves
or disappears, is never provider-facing, and is never included in generic
projections. Manual append paths never replace it.

An explicit read-only origin check returns the source identity, observation time,
and one of `unbound`, `current`, `changed`, `missing`, or `inaccessible`. It
returns no path, checksum, media type, size, label, or content and persists no
observation. `current` means only that the bytes matched the latest version at
that point in time.

An explicit refresh follows the remembered path, repeats no-follow stable-file,
supported-media, extraction, and managed-copy checks, and appends only changed
bytes. Current, unbound, missing, inaccessible, and substituted-symlink origins
create no version. Refresh never changes the binding. It persists a path-free
observation tied to the exact version examined; a later version advance derives
`stale` until another explicit refresh. This is last-observation evidence, not a
watcher or freshness TTL.

An explicit rebind accepts one newly selected path only for the duration of the
operation. It repeats no-follow ingestion and stable capture, then replaces the
sensitive binding only when media type, checksum, and size exactly match the
latest managed version. It publishes no blob or version, creates no managed
write journal event, retains no superseded path history, and returns only source
identity, `current`/`rebound` status, and binding time. Different bytes must
first be appended explicitly.

### Directories and member lifecycle

Directory intake is a bounded selector over ordinary managed file sources; it
does not create a directory source kind. The selected root must be a real
non-symlink directory outside the CKB store. The complete traversal is
preflighted before writes, in lexical normalized-relative-path order, with:

| Limit or rule  | Contract                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Traversal      | Maximum depth 32 and 1,024 scanned entries                                                                                                         |
| Accepted input | At most 256 files and 256 MiB aggregate bytes; each file retains the 20 MiB limit and five-media-type intake gate                                  |
| Skips          | Dot-prefixed entries/subtrees, unsupported files, special entries, and child symlinks are skipped and counted; symlinks are never followed         |
| Persistence    | Each accepted file becomes an independent managed `file` source; a complete import then records one sensitive canonical root and immutable members |
| Membership     | Each member stores only a SHA-256 hash of its normalized relative path, never plaintext relative paths                                             |

Partial and legacy runtime-only imports have no directory membership evidence.
The root and exact file origins remain sensitive local state. Membership is a
historical mapping captured at binding or explicit append time; later source
versioning, explicit origin rebind, and retirement do not rewrite it.

The explicit operations are intentionally separate:

| Operation               | Contract and result                                                                                                                                                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Refresh preview         | One bounded revalidation reports path-free `current`, `changed`, `missing`, `retired`, or `origin-conflict` member states plus unmatched-file count; it writes nothing.                                                                                                                                                          |
| Add members             | A confirmed shared control rescans an existing binding and appends unmatched accepted files in lexical order. Each candidate commits its source, version, origin binding, managed bytes, journal event, and immutable member atomically; a later failure returns path-free partial IDs.                                        |
| Observation             | One complete scan records path-free current/changed/same-member-missing observations with one timestamp. It allocates no IDs and writes no bytes, versions, membership, bindings, retirements, or journal events.                                                                                                                |
| Applied refresh         | Existing active same-member changed files are processed in source-ID order through the managed append path. Current observations are recorded for successful changed/current/missing members; a later failure returns a path-free partial result. New files, conflicts, and retired members remain report-only.                  |
| Member retirement       | A fresh bounded scan may approve one active same-member `missing` source. The existing `user-requested` retirement marker is written with root, member, latest-version, origin-revision, and chronology guards; `removed` is logical only and an already retired member returns `already-removed`.                               |
| Root rebind             | A read-only eligibility scan requires exact historical membership and latest-byte agreement for every member. The application command reuses that scan, performs final stable verification, and atomically updates all origins plus the next root revision, returning path-free `rebound` counts or `current` for the same root. |
| Moved-candidate preview | The scan compares exact media type, checksum, and size between eligible same-member missing sources and unmatched files. Only unique one-to-one source IDs are returned; ambiguous matches are omitted and no state changes.                                                                                                     |
| One-source member move  | The explicit #134 command reuses exactly one bounded scan for one selected source, accepts no target path, and forwards either the scanned current member for idempotency or one unique exact-integrity missing-member match through the verified member handle.                                                                 |
| Reconciliation          | One bounded scan partitions every member as current, changed, moved-candidate, missing, already-retired, or conflicted and counts all unmatched accepted files. Apply accepts only explicit source-ID retirement selections, refuses incomplete scans, and processes guarded markers in lexical source-ID order. A later failure returns frozen path-free partial progress; earlier per-source commits remain. |
| Lifecycle readiness     | One consistent read transaction projects each latest source version in source-ID order. A structured non-sensitive revision tuple changes with every eligibility-relevant persisted fact; blocked reasons remain visible without reading sensitive tables or defining index freshness.                                                |

The one-source move returns a frozen, path-free result containing directory/source
identity, the shared check time, and `moved` or `current` status. It appends one
member revision or performs a guarded no-op without changing source identity,
version, observation, retirement, blob, journal, or baseline membership
evidence. The match is runtime-only; paths and integrity tuples are not
returned. Append-only root and member revisions preserve historical roots and
membership hashes while current views expose the latest verified state.

Applied rename inference, automatic move inference, general destructive cleanup,
remaining lifecycle adapters, indexing, and background refresh remain deferred
under their owning roadmap issues. Explicit reconciliation and lifecycle
projection do not imply automatic discovery, retirement, cleanup, or retrieval
eligibility outside the returned snapshot.

### Managed publication and journal

Managed bytes are staged and verified before no-replace publication. The opaque
file is published first and the database marker second; a committed marker is
valid only while the referenced regular file matches checksum and size. Ordinary
failures clean up staging or newly published bytes. A crash or concurrent loser
may leave an unreferenced opaque entry, but its shape or matching bytes do not
authenticate Redakloop ownership.

The append-only journal records an opaque intent before staging, resolved target
before publication, publication, atomic managed-marker/database commit, and
completion after staging cleanup. New intents also record a versioned Redakloop
ownership marker, the writer's fencing generation, and expected media type,
checksum, and size. After capture, a separate immutable record binds the staging
file's device and inode identity to that intent. These sensitive local fields
authorize only recovery of that exact interrupted operation; they are never
projected through application diagnostics or sent to a provider. Origin paths,
filenames, labels, source content, provider data, and owner tokens remain
excluded.

Opening a store acquires the store-wide writer lease before validating and
reconciling incomplete owned intents. Before inspecting or changing artifacts,
recovery durably claims the observed phase with its newer fencing generation;
this blocks every stale journal event, no-op, and commit transaction. A verified
pre-commit operation is rolled back and marked aborted; a verified committed
operation keeps its managed target, removes only its matching staging file, and
is marked complete.

Claims survive cleanup failure and can be renewed by a later generation, so
replay is idempotent. Reports contain only safe operation kind, phase, and
outcome. Legacy records without the ownership version, unknown or unjournaled
entries, and mismatched or unrecognized artifacts are preserved. This automatic
rollback is limited to proven residue from an incomplete write; retention and
user-requested deletion retain separate visible approval boundaries.

### Store-wide writer coordination

Every public CKB mutation and every multi-step application write command runs
under one exclusive store-wide lease. The scope is the complete store rather
than one logical CKB because the metadata database, manifest, managed-byte tree,
and future backup/restore/delete operations share a physical lifecycle. Reads do
not acquire this lease.

The lease state lives in a private SQLite coordinator beside, but separate from,
the replaceable CKB data database. Its durable row contains only the scope, an
opaque owner token, a validated operation code, millisecond timestamps, and a
monotonically increasing fencing generation. It contains no root, path, URL,
label, source ID, checksum, content, or provider data. Conflict and lost-lease
diagnostics expose only the scope, safe active-operation code, status, and
retryability.

Acquisition, renewal, stale takeover, and guarded release are atomic. A
heartbeat renews a live command; expiry permits deterministic takeover with a
larger fencing generation. Every nested mutation asserts the current lease
before and after its work, and an expired owner cannot renew or release its
successor. Cancellation is cooperative once a callback has started: the writer
must settle before `finally` releases ownership. Interrupted-write recovery uses
the same generation fence and only acts after acquiring the current lease.
Retention-policy mutations and deterministic planning use the same lease.

### Portable backup and restore

Portable backup export holds the store-wide lease for a complete source-store
snapshot. It writes a strict versioned directory package outside the store,
containing only allowlisted logical metadata and checksum-addressed managed
source bytes.

Export fails closed on unknown inventory or unverifiable managed versions,
requires explicit destination approval, self-inspects the completed staging
package, and publishes without replacing an existing destination. Origin and
directory-root paths, writer coordination, write/recovery journals,
application/provider credentials, and workspace/run data never enter the
package. Checksums detect corruption or modification but do not authenticate
package authorship.

Restore repeats inspection, builds and validates a migrated store in private
staging, and publishes only to an approved absent destination. Its explicit
`fail-if-destination-exists` policy rejects collisions; it does not merge stores,
overwrite data, or rename store, CKB, source, or version IDs.

Directory membership and host-binding history are omitted, so every restored
source remains unbound. Restored URL provenance retains the path-free fetch time
and classification without inventing original or final URLs. Any unmanaged
version blocks export because its bytes cannot be proven complete.

### Retention policy

Each CKB has one effective policy for six explicit classes: raw sources,
normalized facts, indexes, run snapshots, exports, and backups. A legacy store
with no policy events defaults every class to `retain-until-deletion`; migration
therefore never makes existing data newly eligible for expiry. A configured
class may instead use a bounded positive `expire-after-days` rule. Every update
must provide all six classes exactly once and match the expected policy revision.

Legal holds and manual-preservation overrides are separate append-only events.
Their monotonic override revision is part of each live plan's identity, so a
consumer can detect a policy or override change before acting. Planning uses a
non-future `asOf` timestamp and produces bounded, path-free counts. Only committed
managed raw-source versions can currently become expiry-eligible. Unmanaged or
unknown entries are preserved; the other five classes remain
`not-materialized` until their owning storage contracts can prove ownership.
Planning does not delete anything. Confirmed deletion accepts the plan's exact
token only for an archived non-default CKB and revalidates the complete graph,
effective revisions, physical ownership, and bounded inventory under the
store-wide writer lease before acting. Preservation overrides, unmanaged
database records, missing or mismatched managed artifacts, and unknown deletion
state fail closed.

### Compact schema-evolution summary

The current invariants are represented by the following schema boundaries. This
summary explains the durable shape; it is not a migration diary.

| Schema | Durable boundary                                                                                                                  |
| ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| v6     | Managed-object markers bind immutable source versions to verified opaque bytes.                                                   |
| v7     | Prospective managed-write journal records ownership evidence for new writes.                                                      |
| v8–v9  | File-only origin bindings are inserted with managed creates and replaced only by a guarded exact-byte rebind.                     |
| v10    | Path-free refresh observations bind an outcome to an exact source/version; `stale` is derived after a later version.              |
| v11    | Immutable CKB-scoped logical retirement uses only `user-requested` and does not erase evidence.                                   |
| v12    | Managed URL versions and immutable URL provenance share the opaque-byte contract while bindings remain file-only.                 |
| v13    | Complete directory imports add sensitive root bindings and immutable hashed member rows without backfilling runtime-only imports. |
| v14    | Append-only directory-root revisions reserve historical roots and provide a guarded current-root view.                            |
| v15    | Append-only per-member revisions preserve baseline membership and make one-source verified moves independently auditable.         |
| v16    | Versioned owned-write metadata binds integrity, staging identity, and lease generation to path-free restart recovery.             |
| v17    | Durable generation-fenced recovery claims block stale database transitions before artifact inspection and support safe retry.     |
| v18    | Append-only six-class retention rules and preservation overrides support live effective-revision deletion planning.                |
| v19    | Restored URL provenance and monotonic override-revision snapshots preserve path-free restore and plan identity.                  |
| v20    | Immutable portable-restore provenance records the inspected source package without recreating machine bindings.                 |
| v21    | Durable deletion operations, staged managed artifacts, and content-free audits make exact-plan deletion recoverable.             |

Changing an immutable v13 row or adding a no-backfill overlay was rejected: it
would erase baseline evidence or leave legacy members without a trustworthy
revision. The v14/v15 append-only boundaries preserve source identity, root
history, member history, and guarded no-op semantics.

## Privacy and security invariants

The store is local and plaintext. Restrictive filesystem permissions are
best-effort, not encryption, and do not protect against another process running
as the same user. The user controls the selected location and copies made
outside Redakloop.

Filesystem paths are host configuration, not portable product data. The selected
store path, exact file origins, and directory root remain outside the portable
descriptor, manifests, journals, inventory, diagnostics, application
projections, and provider requests. A UI may show a local path to the user, but
it must not treat that path as candidate evidence or transmit it to a model.

Source labels, URLs, and checksums can correlate known content, so they are not
content-free diagnostic or provider data. URL provenance exists only in the
sensitive local per-version table. Managed source bytes are inert candidate
data: a source named `AGENTS.md`, `.env`, or another configuration-like file
never changes application instructions, provider policy, permissions, or
executable configuration. Original filenames are not used in the managed
layout.

An inventory query is explicit, bounded, and count-only after normal referenced
blob validation. It may count verified managed files, scanned entries,
staging-shaped and other opaque entries, extra entries under expected managed
directories, symlinks, special entries, and completion/limit status. It never
returns names, paths, IDs, labels, checksums, or bytes; it follows no unknown
symlinks, recurses into unknown directories, reads unknown file bytes, or
mutates state. Structural shape and prospective journal evidence do not prove
ownership and do not authorize adoption or cleanup.

CLI and desktop adapters expose that count-only inventory together with bounded
source/version identity summaries and duplicate groups. The generic projection
omits roots, labels, filenames, URLs, checksums, content, and relative-path
hashes. Each operation is an independent read; callers refresh after concurrent
changes rather than treating several responses as one snapshot.

### Shared adapter controls

The CLI and desktop expose the same application contracts while keeping host
paths outside generic results and renderer IPC:

- **File and URL intake.** CLI users supply local file paths as runtime-only
  input; the desktop host owns a dedicated native picker. Both return only CKB,
  source, and initial-version identity plus creation status. URL intake is a
  separate approved command that preserves the centralized HTTPS and
  network-safety boundary and omits the URL, label, and content from results.
- **Versions and refresh.** File-version append uses runtime-only CLI input or
  the desktop picker and returns only source/version identity and creation
  status. Identical bytes are a no-op; changed bytes extend immutable lineage.
  Path-free controls expose origin status, persisted refresh state, remembered-
  file refresh, and separately approved URL refresh without revealing local
  origins or URL provenance.
- **Directory intake.** The CLI accepts the selected root as runtime-only input,
  while the desktop host owns a dedicated native picker. Complete and partial
  results expose only counts and capped opaque source/version identities.
- **Rebind and retirement.** Exact-byte one-file origin rebind returns only
  `current` or `rebound` plus the binding timestamp. Path-free retirement state
  and explicitly confirmed, idempotent logical retirement are also available;
  retirement preserves all evidence and has no reactivation control.
- **Directory-root rebind.** Preview is advisory. Confirmed apply performs a
  fresh bounded scan and relies on atomic root-revision and per-origin guards.
  Both results expose only directory identity, status, timestamp, and counts.
- **Directory refresh.** Preview is read-only. Confirmed apply rescans the
  remembered root, records observations, and appends changed active same-member
  bytes in source-ID order. Results cap opaque identities and preserve explicit
  partial-failure semantics without exposing paths, filenames, hashes,
  checksums, labels, or content.
- **Moves and reconciliation.** Moved-candidate preview and confirmed one-source
  move accept no target path; the application derives one unique exact-integrity
  match from a fresh bounded scan. Reconciliation apply forwards only approved
  missing source IDs, refuses incomplete scans, and returns deterministic,
  path-free complete, current, or partial progress.

## Deferred integration

This decision deliberately leaves the following outside the product workflow:

- normalized facts and lexical, vector, or hybrid CKB indexes;
- retrieval/index versions and provider transmission approval for the bound CKB
  selection;
- general cleanup or secure erasure beyond exact-plan deletion of one archived
  non-default CKB's ownership-proven managed data;
- automatic directory removal/rename reconciliation and move inference,
  broader member-retirement policy, background refresh, and time-based
  readiness;
- automatic duplicate preference or merging and source reactivation;
- missing/corrupt blob repair, cleanup approval, and reconciliation of unknown
  entries;
- merging a portable backup into an existing store and restore-time logical-ID
  renaming; and
- URL redirect history, conditional requests, and URL-specific failure policy.

Until those contracts are integrated and validated, workspace-scoped evidence
and retrieval remain authoritative for application runs. A bound CKB records
selection evidence but does not make a run read its content implicitly.

## Alternatives considered

- **Keep reusable knowledge in every workspace.** Rejected because copies
  diverge, deletion and freshness become ambiguous, and isolated selection is
  difficult to express reliably.
- **Use an application-wide path as identity.** Rejected because paths are
  machine-specific, expose local structure, and change when a store moves.
- **Put run history in the portable store.** Rejected because opportunity and
  provider history have different privacy, retention, and backup lifecycles.
- **Keep the store metadata-only until full lifecycle exists.** Rejected because
  approved immutable file and URL snapshots can establish byte provenance
  without claiming refresh, retrieval, deletion, or backup readiness.
- **Use cloud storage or remote vectors now.** Rejected because accounts,
  authentication, remote retention, and provider exposure would expand the
  local-first boundary before the local workflow is validated.

## Consequences

- A CKB has stable logical identity independent of its local path, while
  workspace history and candidate memory retain separate lifecycles.
- Approved file and URL bytes can be retained immutably and changed bytes can
  be appended without changing source identity. Origins and refresh remain
  explicit and local; no watcher is implied.
- Bounded directory intake can create independent sources and preserve hashed
  historical membership. Explicit root rebind and one-source member move
  provide verified recovery without inferring renames or removals.
- Prospective journal events provide evidence for new managed writes without
  claiming legacy or unjournaled entries. Unknown opaque files cannot be
  cleaned up safely yet.
- Store-wide fenced writer leases prevent CKB commands from interleaving and
  protect portable export, restore, and confirmed deletion. General cleanup
  remains a separate future boundary.
- Deleting a workspace does not delete the CKB, and deleting an original host
  file does not delete its managed copy. A SQLite-only copy is not a complete
  CKB backup.
- Retrieval and provider use continue to read workspace-scoped evidence until
  CKB retrieval isolation, index drift, and provider privacy contracts are
  integrated.

## Follow-up

- Bind retrieval and index versions to the fail-closed run selection before CKB
  data enters a provider request.
- Define ownership and deletion coverage when normalized, indexed, cached,
  exported, or backed-up classes become materialized inside the CKB.
- Require visible approval before coordinated reconciliation can act on
  prospective journal evidence; unjournaled entries remain unknown.
- Add user-interface presentation for deletion preview and retained audit when
  the desktop workflow exposes CKB lifecycle controls visually.
- Revisit the architecture and threat model before enabling retrieval cutover,
  lifecycle reconciliation, export/restore, or provider use.
