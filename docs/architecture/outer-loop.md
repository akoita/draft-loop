# Outer loop: production quality diagnosis

For a maintainer or operator who wants to know how Redakloop finds recurring
quality problems in production runs, and how to act on what it reports.

The outer loop watches finished production runs, groups their failures into
patterns, and proposes fixes for a person to accept. It never sits in a run's
path, never reads candidate material, and never files an issue or changes code
on its own. Rollup: #2914.

## How it works

```mermaid
flowchart TB
  subgraph Runtime["Hosted service"]
    direction LR
    W[Worker runs] -->|content-free spans| S[(run_spans)]
    A[API] -->|finding decided| L[(Cloud Logging)]
  end
  subgraph Sweep["Daily sweep in the worker"]
    direction LR
    D[Digest of yesterday] --> I[Insight ledger]
    D --> QD[(quality_digests)]
    I --> QI[(quality_insights)]
  end
  subgraph Diagnosis["Morning diagnosis"]
    direction LR
    AG[Scheduled agent] --> P[Report with proposals]
  end
  S --> D
  D -->|quality digest| L
  I -->|quality insights| L
  L -->|read-only log reading| AG
  P -->|owner says yes| O[Issue, synthetic eval case, severity change or dismissal]
```

| Part      | What it does                                                                                                                                                                                | Where                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Signals   | Spans per author, critic, revision and retrieval call; one log line per finding decision                                                                                                    | [Run traces](runtime-and-trust.md#run-traces)         |
| Digest    | Reduces one UTC day of spans to counts, codes, model ids and sample run ids, plus output quality by model pair, member outcomes, cover letter help, cost forecasts, step latency, and week-over-week trends | `packages/application/src/quality-digest.ts`          |
| Ledger    | Tracks each pattern's status across days                                                                                                                                                    | `packages/application/src/quality-insights.ts`        |
| Sweep     | Builds the digest, updates the ledger, logs both                                                                                                                                            | `apps/worker/src/quality-digest-sweep.ts`             |
| Storage   | `quality_digests`, `quality_insights` and `cover_letter_check_counts`, deployment-wide, content-free                                                                                        | `packages/storage-postgres/src/quality-digests.ts`    |
| Diagnosis | Verifies patterns, cites code, proposes outputs                                                                                                                                             | An operator's scheduled agent; not in this repository |

## One day

```mermaid
sequenceDiagram
  autonumber
  participant Sch as Scheduler (every 10 min)
  participant W as Worker start
  participant PG as Postgres
  participant Log as Cloud Logging
  participant Ag as Scheduled agent
  Sch->>W: start
  W->>PG: claim yesterday in quality_digests
  alt day already claimed
    PG-->>W: no row inserted, stop
  else first start of the day
    W->>PG: organisations active yesterday, less the synthetic ones
    loop each organisation, as that tenant
      W->>PG: its spans that started yesterday
      W->>PG: its decided findings, exports, refunds, stopped runs
    end
    W->>PG: save digest, upsert ledger rows
    W->>Log: quality digest, quality insights
  end
  Ag->>Log: read yesterday's lines
  Ag->>Ag: pick up to 5 patterns, verify up to 3 runs each
  Ag-->>Ag: report with code citations and proposals
```

- **Once a day.** The worker already starts every 10 minutes. The first start
  after midnight UTC claims the previous day by inserting its row, so only one
  start builds it.
- **Members only.** The sweep skips the synthetic organisations, the deploy
  smoke's `smoke` and the directory reviewer's `directory-review`, so their
  scripted runs never move quality or its trend (#3444). The digest's
  `syntheticOrganisations` counts how many it skipped.
- **Tenant isolation.** Spans are read one organisation at a time, acting as
  that organisation, so row-level security still applies. Only counts leave.
- **One count per run.** The digest's `quality` counts each run once a day, by
  its latest arrival at review and that arrival's running cost (#4217). A run
  that reaches review on two UTC days counts on both.
- **Member outcomes.** The digest's `outcomes` count, per author and critic
  model, findings accepted or rejected, drafts exported, runs refunded and
  runs stopped, plus `feedbackNotes` sent that day. A run without an
  evaluation counts under `unknown`. Run ids stay inside the sweep. Each
  `trend` pair carries `outcomes.current` and `outcomes.previous`, with the
  week's `acceptRate` next to its ready rate; `trend.feedbackNotes` compares
  the two weeks' notes.
- **Cost forecast.** The digest's `forecast` compares each run that reached
  review with the cost forecast before its first paid call (#4138):
  `medianError` as a share of the real cost, and `underHigh`, the runs that
  stayed under the high estimate. A run that crosses midnight UTC is left out.
- **Cover letter help.** The digest's `coverLetters` counts how the Cover
  letter tab's help was used that day, across every organisation (#3282). The
  table lists each field. No letter, kit or id leaves the database.
- **Failure.** A sweep error is logged as `quality digest failed` and never
  touches a run. The day stays claimed, so it is not retried.

### Cover letter fields

| Field           | What it counts                                                                         |
| --------------- | -------------------------------------------------------------------------------------- |
| `kits`          | Writing kits saved                                                                     |
| `checks`        | Letters Check my letter checked, from `cover_letter_check_counts`, a date and a number |
| `fullDrafts`    | Full letters a model drafted, not based on another version                             |
| `letters`       | Applications with a cover letter version saved that day                                |
| `editedLetters` | Of those, the ones whose newest version that day the candidate edited                  |
| `editedShare`   | `editedLetters / letters`, to four places; `null` on a day with no letter              |

- **Full drafts and the risk choice.** The one-time "I accept the risk"
  choice is kept in the browser, not on the server. The web drafts a full
  letter only after it, so `fullDrafts` counts the drafts made after the
  choice. A draft an agent asks for through the API is counted too. An
  annotated draft, made only to be rewritten beside it, is not counted, and
  neither is it the day's letter; the candidate's rewrite is.
- **Edited share.** Downloading a letter is not recorded, so the share reads
  saved versions, not exports. A version counts as edited when the candidate
  rewrote one paragraph, or saved it from another version without the critic.
  The newest version of the day stands for the one the candidate would send.

## Pattern statuses

Each pattern is keyed by its mechanism, for example
`failure:author:<model>:invalid-response:max_tokens`,
`patch-rejection:<code>`, `retrieval:empty` or `retrieval:single-source`.
A quality drop is `quality-drop:<ready-rate|readiness>:<author model>:<critic
model>`: the last seven days fell more than 5% against the seven before, with
at least five evaluated runs in each week.

A latency rise is `latency-rise:<operation>:<step>:<model>`: the step's p95
duration over the last seven days rose more than 25% against the seven before,
with at least ten finished spans in each week. The weekly p95 is the
span-weighted mean of the daily p95s, so it is an approximation.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> new: first seen
  new --> recurring: seen on a later day
  new --> resolved: 14 days unseen
  recurring --> resolved: 14 days unseen
  resolved --> recurring: seen again
  new --> dismissed: listed in dismissals
  recurring --> dismissed: listed in dismissals
  resolved --> dismissed: listed in dismissals
```

A `recurring` pattern stays `recurring` each day it is seen, and a `dismissed`
one stays `dismissed` even when it is seen again. Dismissals live in
`qualityInsightDismissals`.

The diagnosis reports only `new` and worsening `recurring` patterns, so a
known problem is not reported every morning.

## Privacy

- **Content-free.** Spans accept only listed attribute names with short
  identifier values. The digest and the ledger hold codes, model ids, counts
  and at most three run ids per pattern.
- **No member text.** The finding decision log line carries the finding code,
  category, severity and decision, never the finding message or the member's
  rationale.
- **No transcripts to a model.** The diagnosis reads these signals and the
  source code only. It never sends a run's material to a model.
- **Public issues.** A proposed issue is anonymised: codes, counts, versions
  and code citations. Run ids stay in the private report.
- **Checked by code.** The diagnosis runs every draft through
  `node scripts/public-text-check.mjs --strict` before showing it, and again
  on the approved text. Strict mode also refuses quoted passages and pasted
  log lines, so an issue describes a log in codes and counts, never copies it. The Public text check workflow scans every issue, PR,
  comment, review and PR commit message after posting, with a private
  deny-list from the `PUBLIC_TEXT_DENYLIST` secret. A hit fails the run and
  labels the item `privacy-check`; the log never prints the value.

## Act on a report

| You want to                           | Do this                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Fix a pattern                         | Say yes to the proposed issue; it is filed and linked to the pattern                                                |
| Stop a pattern being reported         | Add its key, a reason and any issue number to `qualityInsightDismissals` in a PR; the next sweep marks it dismissed |
| Turn a failure into a regression test | Accept the proposed synthetic eval case; it reproduces the failure's shape with fictional data                      |
| Change a finding's severity           | Accept the proposal after it is checked against the labelled failure taxonomy (#1105, #1106)                        |

## Check that it runs

On a deployed environment, read the worker's logs for the last day with the
filter `jsonPayload.message="quality digest"`. Expected: one line per day
after the first worker start past midnight UTC. If there is none, look for
`quality digest failed` with the same filter style. A day with no runs still
produces a digest with `runs: 0`.
