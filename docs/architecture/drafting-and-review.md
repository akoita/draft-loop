# Drafting and review architecture

This page explains how Redakloop turns approved evidence into a CV: how the
author drafts, which checks the draft must pass, how the critic reviews it, how
a revision works, when the loop stops, and how an approved CV is rendered.

It is written for contributors who change the author, the critic, the checks or
the renderers. For the system map, read the [architecture overview](overview.md).
Sources and profiles are in [Candidate evidence](candidate-evidence.md), and
workflow states and provider controls are in
[Runtime and trust](runtime-and-trust.md). What a run remembers between
calls and rounds is in the [memory model](memory.md).

## Contents

- [A run at a glance](#a-run-at-a-glance)
- [Planning the application](#planning-the-application)
- [Evidence the author receives](#evidence-the-author-receives)
- [What the author writes](#what-the-author-writes)
- [Grounding checks](#grounding-checks)
- [Requirement coverage](#requirement-coverage)
- [How the critic reviews a draft](#how-the-critic-reviews-a-draft)
- [Deterministic quality warnings](#deterministic-quality-warnings)
- [Revisions](#revisions)
- [When the loop stops](#when-the-loop-stops)
- [Approval and review edits](#approval-and-review-edits)
- [Rendering and export checks](#rendering-and-export-checks)

## A run at a glance

Redakloop applies the evaluator–optimizer pattern to a factual workflow. The
author generates, the independent critic evaluates against a visible rubric,
and each revision is one bounded step. The screens say "author" and "critic"
because that is clearer to candidates.
[ADR 0003](../adr/0003-evidence-grounded-evaluator-optimizer.md) records the
decision.

```mermaid
flowchart TD
  plan["Application plan<br/>themes, what leads, what to cut"] --> evidence["Evidence retrieval<br/>chronology, priorities, required sections"]
  evidence --> draft["Author drafts"]
  draft --> grounding{"Grounding checks"}
  grounding -->|block fails| trim["Drop or shorten<br/>failing blocks"] --> critique
  grounding -->|whole draft fails| retry["Author retry with<br/>a revision report"] --> draft
  grounding -->|passes| critique["Omission check<br/>and critique"]
  critique --> stop{"Stop rules"}
  stop -->|findings to fix| revise["Targeted revision<br/>(patch)"] --> grounding
  stop -->|ready, stable,<br/>budget or pause| review["Candidate review<br/>decisions and edits"]
  review --> approve["Approval binds<br/>one exact version"]
  approve --> export["Render and<br/>export checks"]
```

With `DRAFT_LOOP_WRITING_LOOP=on`, the [writing loop](writing-loop.md) replaces
the plan, the draft, its grounding checks, the targeted revision and the critique: the
writer corrects its own lines, code never edits them, and one review reads the
printed CV as a recruiter. It is off by default, and this page describes the
default.

The rubric covers factuality, evidence support, requirement coverage and
quality. Findings are structured, severity-rated, and linked to claims,
sections or source locators where possible.

A critic can find a problem but cannot establish truth. The candidate's
evidence and decisions stay authoritative.

![Evaluator–optimizer loop: canonical inputs feed the author draft, a structured artifact with evidence links is evaluated by an independent critic and deterministic checks against a visible rubric, accepted findings drive a bounded revision, and the loop stops when stable, on budget exhaustion, or on early user review before human approval and export.](../assets/evaluator-optimizer-loop.svg)

## Planning the application

Before the first draft, the run decides what the CV should lead with. The plan
step makes at most three provider calls:

1. **The author model plans:** the job's 3 to 5 ranked central themes, each
   linked to requirement ids and to the approved evidence that best proves it;
   what leads (the summary angle and 3 to 5 core-area items); and what to drop
   or compress. A theme with no supporting evidence is a **gap**, never a claim.
2. **The critic model reviews the plan** for fit to the job and answers accept,
   or revise with specific points.
3. **On revise, the author revises the plan once.** There is no second review.

The plan holds short user-visible text and ids, never reasoning or facts of its
own.

### Validation

`validateApplicationPlan` (`packages/schemas/src/application-plan.ts`) rejects
an evidence id the request's approved evidence lacks, an unknown requirement id,
and a core area that serves a gap.

- **A rejected first plan** fails the step as an invalid response, which can be
  retried, and names the failed checks as codes and paths.
- **A rejected revision** does not fail the step. The reviewed plan stands, and
  the revision's step record keeps the failed checks (`rejectedDiagnostics`).

Evidence is sent under the same short aliases as drafting.

### CV selection from the ledger

With `DRAFT_LOOP_CV_SELECTION=on`, the plan step first selects from the
accomplishment ledger of the run's pinned profile version
(`packages/application/src/run-cv-selection.ts`). It is off by default until a
paid measure decides.

1. The critic model reads every entry the CV may use against every requirement
   of the job (#4102). Each call holds 72 entries and all the requirements, and
   answers one row per entry with the requirements it meets, fully or in part.
   Each group is read twice at the same time, because one reading varies between
   runs (#4112). A requirement is met when one reading says so and the other
   agrees at least in part. Any other mention counts in part. The calls are billed on the plan review
   (`packages/application/src/cv-selection-entry-check.ts`).
2. Entries that neither reading answered are asked once more, in one call. An
   entry with one reading keeps it. An entry still
   unread is recorded in `uncheckedEntryIds`, and its reason says it was not
   checked. An entry with no answers that is not listed there was read and judged
   to meet nothing.
3. Retrieval stands in for unread entries only: one among the first three
   matches of a requirement counts as a partly match. It uses the hybrid
   retrieval of the requirement-evidence map. When every call fails, the whole
   selection rests on it.
4. A fixed rule places each entry in must-include, should-include or cut, with
   its reason, inside the profile's role frame
   (`packages/application/src/cv-selection-tiers.ts` and
   `cv-selection-distinct.ts`).

The kept entries form a ranked shortlist of at most 30, the size a two-page CV
has room for, listed strongest first:

- **Must-include** entries support a critical or high requirement, or support
  any requirement with a measured outcome. They are never trimmed, so at most 14
  hold this tier: the strongest entry for each critical or high requirement,
  then the strongest of the rest. The others become should-include
  (`packages/application/src/cv-selection-must-include.ts`).
- **Should-include** entries support a lower requirement, partly support two or
  more requirements, or show a measured outcome.
- **One partly match alone** earns no place. It is kept only while the shortlist
  has room, and only on a critical or high requirement.
- **A broad requirement**, such as years of experience, counts for little and
  never keeps an entry. A requirement is broad when more than eight entries
  partly support it and they are over a quarter of the entries read.
- **A shared answer** counts less. When more than eight entries give the same
  answer to a requirement, each one's share of the ranking score shrinks, so the
  few entries that meet a specific need outrank those that meet common ones (#4105).
- **A listed role left empty** keeps its two best matches.
- **A companion** is an entry the shortlist had no room for that stays beside
  a kept entry of the same project or role answering one of the same
  requirements. At most two stay per project or role, and twelve in all.
- **One accomplishment takes one place** (#4020). Entries whose actions share
  60% of their significant words count as one, and the strongest stays. For two
  long wordings, eight shared words and half of the shorter one are enough.
- **A list of tools** with no stated outcome is never must-include.
- **Each dated job** shows up to four distinct entries, even when no
  requirement asks for them. Subjects with the same years and employer are one
  job.
- **A major project**, one with at least six entries, shows its strongest
  measured outcome, even when no requirement asks for it.
- **The two projects that fit the job best** show one in five of their entries,
  up to ten, strongest first (#4056). Such a project is a major one that holds a
  must-include entry (`packages/application/src/cv-selection-depth.ts`).
- **Partly matches compete on worth** (#4080). In a dated job and in the four main
  projects, an entry that supports a requirement keeps its place. The other
  places go to the entries that say the most: led or owned work, with an
  outcome, in detail (`packages/application/src/cv-selection-worth.ts`). A main
  project is a major one with a supporting entry, and shows one in five of its
  entries, up to ten.
- **An entry that only names a job held** takes no place.

When the step fails, the run goes on without a selection. Its record names the
step that failed and the error's class, never its message (#4032), and the
grading already paid for still counts in the run's cost.

With `DRAFT_LOOP_CV_SELECTION_FILL=on` as well, the author step adds each
chosen entry its draft leaves out, must-include entries first
(`packages/application/src/cv-selection-fill.ts`). The line goes under the
entry's role in the accomplishment's own words, and its claim cites the sources
the entry rests on. It also gives the entry's measured result when the cited
passages show its figures and the line stays within 45 words (#4110). A line's place says who the work was done for, so it is
never guessed (#4000):

- **Work for an employer** goes under that job's header, before the next one.
  Two jobs at one employer are told apart by their years, then their title
  (`packages/application/src/role-header-match.ts`).
- **Work on a named project** goes under the line that names the project, else
  under a heading of its own in Projects.
- **Project work the profile does not name** goes after the Projects lines that
  share at least two product names with it, else before the first project.

A draft with no Projects section gets one after Experience (#3946). A
should-include line is not added to a series that already holds six bullets in
a row, and a must-include line always is (#3983). In Projects, a project with
a heading line is its own series and lines with none share one (#3985). A full
series under a role still takes a further fact of that role on a line the app
wrote there: at most three entries and 45 words a line, each with its own
evidence link (#4017).

Two wordings of the same work are added once. When the draft is in another
language than the profile, a chosen entry counts as stated when a line cites
its passage, and no line is added in the profile's words (#4000).

One warning lists the added lines. An entry the app could not add keeps its
finding, which gives the reason: nothing to cite, a figure its excerpts do not
show, no job or project to put it under, a full series, or another language.
When an entry's
quote stops before a named figure, such as a tool's version, the fill also
cites the candidate's passage that states that name and figure (#3975). An added
line in an English CV says "the manager" where the profile says "his manager"
(#3979) and "earned the contract" where it says "earned him the contract"
(#4108). It leaves out a later clause that opens with "he" or "she" (#4099). A
resumed step reads the profile's facts again, so its lines stay cited. No
model call. It is off by default until a measured review decides.

The same setting keeps Experience in one section
(`packages/application/src/author-experience-sections.ts`, #4066). A section
that is one job, with a title its dated role line already holds, joins the
Experience section before it, so the job prints once and the steps below see
every role. When only the title names the employer, and the reviewed profile
holds that job with a source, the name moves into the role line first (#4114).

In every setting, a section with the same kind and title as the one just before
it joins that section, so a CV never prints "Experience" above each job
(#4091).

The writer's lines also lose a heading repeated as their label ("Education: MSc"
under Education) and, in an English CV, a possessive that narrates the
candidate: "his internship" becomes "the internship"
(`packages/application/src/author-line-polish.ts`, #4099).

The same setting restores a dated role the draft leaves out of Experience
(`packages/application/src/author-role-restore.ts`), before the entries are
added. The role line states title, employer and dates from the reviewed
profile, sits in career order, and cites the candidate's sources of those
facts. An older job at an employer the draft names only for a newer one counts
as left out (#4000). A title the profile holds as a narrated sentence is left out of the
line. A role whose facts carry no source keeps its blocking finding.

It also writes a required Education, Skills, Certifications or Languages
section the draft lacks (`packages/application/src/author-section-restore.ts`),
after the entries are added. The section holds the profile's facts of that kind
that the candidate's material states, that the run's usage levels allow in a
CV, and whose figures their sources show. Skills go on one line, the ones the
job names first; the other sections get one line per degree, certificate or
language. One warning names the sections written. A section the profile cannot
fill keeps its blocking finding.

Last, it puts Experience in date order
(`packages/application/src/author-role-order.ts`): each dated role moves with
its lines so the most recent comes first, and one warning says so. Words never
change, and a role whose end date cannot be compared keeps its place.

In every environment, whatever that setting says, the author step adds the
contact details a CV header lacks
(`packages/application/src/author-contact-restore.ts`, #4054). When the header
has no email or no phone and the reviewed profile states one, a line under it
gives them, with a missing LinkedIn or GitHub profile. The line cites the
candidate's material and follows the run's usage levels. A postal address is
never added, and a detail the candidate's instructions mention is left to the
writer. One warning says so without repeating the details.

A revision starts from the writer's own lines
(`packages/application/src/author-revision-base.ts`). The lines the app added
cite the career profile, not a retrieved passage, so the writer could not cite
them again: a targeted revision would be refused whole and a full one could
empty a required section. The app adds them again after each revision (#3925).

An app line with a review finding on it is the exception, so the finding can be
fixed (`packages/application/src/author-flagged-app-lines.ts`, #4004):

- **A retrieved passage states it:** the line is handed to the writer, citing
  that passage, and becomes the writer's own. When the person asks for a change
  in words, every such line is handed over.
- **No passage states it and the finding blocks:** the line is left out.

A line that holds two accomplishments is split first when the finding names only
one, and the writer gets both, so taking one out cannot lose the other
(`packages/application/src/author-shared-app-line.ts`, #4102).

Either way the app does not add the flagged line again in that round. When the revision no
longer states it, a `selection-entry-flagged` warning says so in place of the
missing-entry finding.

Should-include lines are added only while the completed draft keeps to its page
target, measured as it is exported. A `selection-entry-over-page-target`
warning lists the others. Must-include lines are always added (#4004).

A run pins the profile version its start names. A start that names none, such
as an agent's or a new review of an application already reviewed, pins the
workspace's newest reviewed version (#3814, `apps/api/src/run-start-profile.ts`).

A `run.cv-selection` event keeps the selection, or says why there is none:
no pinned profile, no requirements, no ledger, a ledger of an older profile
version that could not follow to the pinned one, or a failure. The step never fails the run. A database read or write
of the step that fails is tried again three times, without a second grading
call (#3810). The writer receives the kept entries from `cli-author-v23`
(#3570). A run resumed after a restart reads its recorded selection back
(#3786), and selects again when that record cannot be read or used. From
`cli-author-v28` the plan calls read it too, as a bounded `selectionPlan`
input (#3792):

- **Per requirement:** the preferred example and up to two alternatives, each
  with its role, tier, a short fact and the retrieved evidence ids that state
  it. Supported comes before partly supported, then must-include first.
- **Cuts:** up to 12 entries the selection left out on purpose.
- **Gaps:** the requirements no citable kept entry answers. An entry that no
  retrieved chunk states is never offered as an example.

The view is guidance, not evidence: only the entry's short action is sent,
never its excerpt, and candidate directions take precedence. A run without a
selection, or on an earlier author version, sends the plan request unchanged.

**Run details** shows it as "Accomplishments selected": each kept entry by
tier with its words from the ledger version, its role, the requirements it
answers and its reason, then the requirements nothing answers, with the
left-out entries folded. A run without a selection says why in one line.

### Running and resuming

`packages/orchestrator/src/application-plan.ts` runs the step through the
`ApplicationPlanner` port, and `packages/application/src/application-plan-agent.ts`
implements it with the run's author and critic models.

- Each call is saved on the run snapshot (`applicationPlan`) when it completes,
  so a resumed run continues mid-plan without repeating a call.
- Each call's cost adds to the run cost. The cost budget is checked before each
  call and before the draft, and a call whose estimated worst cost would pass
  the limit is refused before it is sent.
- `applicationPlan: false` in the run options turns the step off for tests.

### How the plan is used

The plan goes to the author as guidance on every round. The prompt states that
the plan is not evidence, that grounding applies as before, and that a
candidate direction outranks it.

The critic's emphasis review takes its central themes from the plan
(`emphasisPlanThemeSourceInstructions`) and reports a plan gap as
`emphasis-theme-gap`. The plan is recorded as a `run.application-plan` event
and shown in **Run details** as "Application plan".

Runs on author templates before `cli-author-v11` do not plan and resume
unchanged.

## Evidence the author receives

### Requirements from a local job document

When a run selects no reviewed opportunity brief, the application extracts
complete list items and paragraphs from the local job document. It joins
wrapped lines, removes Markdown heading structure, and gives every unit neutral
`medium` priority.

This makes no claim that every paragraph is a hiring criterion: choosing
requirements and priorities belongs to the reviewed brief.

The fallback refuses, with a message pointing to a reviewed brief:

- documents over 64 KiB, more than 100 units, or units over 2,000 characters;
- empty or heading-only input, code fences and tables.

It never silently truncates source text. Pinned contexts are never
re-extracted on resume, so a corrected interpretation needs a new reviewed
context.

### Evidence limits

- **`retrieval` mode:** at most 20 chunks and 128 KiB of serialized evidence.
- **`full-source` mode,** the default for a CKB workspace, replaces those limits
  with its own size budget, which an optional workspace cost cap can lower.
  A run above that cap or budget adds requirement-picked chunks to
  retrieval's excerpts;
  see [Evidence mode](../reference/cli-and-desktop.md#evidence-mode).

Every reservation below shares these limits. When protected evidence cannot
fit, retrieval fails visibly before any provider call. All queries run locally,
add no provider call and infer no dates.

### Requirement-evidence map

When a run has requirements and full-source chunks, it maps each requirement
to at most eight chunks. The local embedding model ranks by meaning first, then
keyword matches fill the remaining places. Without a calibrated model, or when the model fails, the map is keyword-only
and says why.

The map is built beside the run (`run-evidence-map-recording.ts`), so the
writer does not wait for it. The local model holds the worker's thread while it
reads, so it reads one passage at a time, and only while the run waits for a
model's answer (`run-model-wait.ts`, #4163). A run that writes, picks or grades
from the map waits for it at that point, and what is left is then read at once. A run that fails, pauses or stops ends the build,
and its next start builds the map again.

On the hosted service, the model reads each passage once
(`stored-passage-embedder.ts`, #4130). Later runs and restarts read its vector
from [storage](storage-and-tenancy.md#postgres-and-the-hosted-driver), also
after a build that stopped half-way. Only new or changed passages, or a new
model version, are read again.

The map is printed when it is ready and recorded as a content-free
`run.requirement-evidence-map` audit event: ids, source lines, origins and
scores, never text. By default it does not change what the writer or the critic receives.
`GET /v1/workspaces/:workspaceId/runs/:runId/requirement-evidence` reads it
back with each candidate's source name, lines and grade. **Run details** shows
it as **Evidence for each requirement**: the sources for each requirement, with
scores, match and grades under Advanced options. Sources graded as not
supporting are left out of the simple list.

With `DRAFT_LOOP_EVIDENCE_RERANK=on`, a local cross-encoder reads each
requirement with each of its candidates and reorders them, best first. It keeps
every candidate, because its scores are too low to cut on. On graded runs it
ranked a supporting chunk above an unsupportive one in 84% of pairs, against
50% for cosine similarity (#3020). The model lives in
`DRAFT_LOOP_RERANKER_MODEL_DIR`; without it, or when it fails, the map keeps its
order. The preflight and the audit event say whether the map was reordered and
how long it took. Reranking is off by default.

With `DRAFT_LOOP_EVIDENCE_GRADE=on`, the first critique grades each candidate
as supports, partly supports or does not support. That is one extra call on the
critic model, billed on that critique. A content-free
`run.requirement-evidence-grade` event records the grades by id. A failed call
leaves the map ungraded and never fails the critique. Grading is off by default.

`DRAFT_LOOP_EVIDENCE_MAP` names where runs use the map. Unset, only `fallback`
is on; `off` turns every use off; a list turns on only the uses it names. With
`fallback`, a run above its budget or cost cap adds each requirement's map
candidates instead of its shared-word picks. A paid comparison (#2985) found
this recovered about two thirds more accomplishments than shared-word picks at
about the same cost. The `writer` and `critic` uses stay opt-in: on full-source
runs they cost about $0.21 more per run without recovering more. With `writer`,
the writer's achievement plan gives each requirement its best sent map
candidate before falling back to shared words; the plan step reads the same
plan, so both keep one cached prompt prefix. With `critic`, the critic's
achievement plan and its plan review follow the map the same way, and the
omission check cites each map candidate for the themes its requirement belongs
to, so evidence that meets a theme in other words is checked against the CV.
Pairs the run's grade marked as not supporting are left out of the check. The
measurement behind it is
[Requirement-evidence retrieval](../evaluation/requirement-evidence-retrieval.md).

### Required CV sections

Before evidence reaches the author, bounded supplementary searches reserve
content for required CV sections. If a search limit is reached without
establishing a section's content, drafting fails visibly, because the search
cannot establish absence.

### Chronology

Dated headings keep a candidate's career ranges available even when the
headings contain no job-query terms.

- **Local sources without a CKB selection.** Author and critic retrieval
  reserves space for dated Markdown headings from the exact pinned source ids
  and checksums. Headings keep their text, chunk identity and source
  references, and ranked evidence fills the remaining slots after duplicate and
  unapproved-source filtering.
- **CKB workspaces requiring Experience.** The selected-version route also
  reserves matched dated headings. Fixed local lexical supplements cover English
  month and ongoing-end terms and the years 1900–2099, in batches below the
  query-term cap. Each query returns at most 100 hits, and fallback results are
  ignored.
- **Merging.** Discovered headings are deduplicated and kept ahead of ranked job
  evidence, then merged with candidate-priority evidence and the required-section
  supplements. Indexed chunks are never changed.

The heading scan reads at most 100 pinned sources and 100 heading chunks per
source. It recognizes Markdown headings with a year range or an ongoing end
marker, and never infers dates or repairs chronology.

Retrieval fails closed on missing or mismatched sources, a scan overflow, a
saturated supplement, or headings that cannot fit or are lost in the merge.
This is bounded discovery, not an exhaustive chronology inventory, and the
ordinary CKB lifecycle and freshness checks still apply.

### Role records

For each discovered heading, retrieval assembles a bounded role record from that
source version. Sources are read through the managed store and chunked with the
same verified derivation as the lexical index.

- **Contribution first.** An explicit contribution region, such as `His work:`
  or `CV-usable facts`, is preferred over introductory platform or team context.
  It stops before a sibling or ancestor heading, or another dated role.
- **Whole blocks only.** Complete paragraphs and top-level list items, with their
  nested continuations, are chosen by lexical overlap with the job query and
  kept in source order. Blocks may be left out to fit the 4,000-character limit,
  but a block is never truncated and a nested caveat never leaves its item.
- **Fallback prefix.** Without a contribution region or project groups, the
  record is the heading and its following whole chunks, up to the next
  same-level or higher heading, another dated role, or the record limit. An
  overflowing chunk is not skipped to reach later material, and a heading with
  no eligible body that fits stays as it is.
- **Identity.** A combined record gets a deterministic identity from its parts
  and keeps the pinned source, version and full line ranges. Provider evidence,
  inspection and diagnostics all use the same records.

Source identity, lifecycle, checksums and exact heading matches are verified
before assembly; other versions and local paths are never substitutes. No role
record is read when Experience or dated headings are absent.

### Project groups

Explicitly independent roles can hold project-labelled source groups.

- **Requested projects come first.** Exact source titles or declared aliases
  named in the candidate's instructions reserve evidence in instruction order,
  with their descriptor, production limits and nested caveats.
- **Unrequested groups need real overlap** with the job's terms; a project name
  alone does not establish relevance.
- **Overflow.** A requested project that cannot fit the role record may add its
  own source-backed overflow record, with the same per-record limit. Whole
  bundles from one role and source may share a record when they fit. Overflow
  records use the priority slots ahead of generic matches and never repeat a
  project already in the role record.

Groups share the 4,000-character role limit and use no extra retrieval slots.
Selection never invents an alias or truncates a limitation to fit, and local
omission reasons stay visible. Supplying a
requested project's evidence lets the author judge fit; it does not force the
project into the CV.

### Candidate priorities

When the candidate's drafting instructions are not blank, CKB retrieval also
queries the first explicit sentence-level `Prioritize` clause, or the trimmed
instructions when there is none, with at most 2,000 characters and 20 hits. The
full instructions still reach the author unchanged.

- Up to three distinct matched chunks that are not single-line headings are
  reserved, in query order, after chronology and before general job results.
- The merge keeps the largest prefix of those chunks that fits beside
  chronology and required-section evidence.
- Only Experience may reuse evidence already supplied by chronology. Other
  required sections keep their own supplements, so policy text that mentions
  education, credentials or languages cannot displace their source records.
- A required record found by the general query stays reserved even beyond the
  priority prefix, and a duplicate id takes one slot.

Retrieval fails when matched priority evidence exists but not one chunk fits.
Lexical matches select input; they do not prove job fit or resolve uncertain
claims.

### Production experience and contact records

- **Production experience.** With a Skills section configured, one cached local
  `production experience` query (20 hits) runs. A substantive explicit
  `Production experience:` record, plain or Markdown, takes precedence in the
  Skills supplement. Unavailable, negative, heading-only and fallback results
  are never promoted.
- **Contact record.** One matched candidate contact record is reserved for the
  header, even when Header is not a required section. Selection needs an actual
  field in explicit candidate contact context; policy mentions and unavailable
  values do not qualify. The chunk keeps its exact text, identity and
  provenance.
- **Name heading.** When the contact record's source opens with a top-level
  heading that names a person, such as `# Jane Doe` or
  `# Candidate profile: Jane Doe`, that heading chunk is reserved beside the
  record, so the author can cite the name (#3296). A heading that names a
  document, such as `# Curriculum vitae`, is not. The name is best effort: it
  never displaces required evidence.

## What the author writes

The author returns a structured proposal of semantic sections: header,
summary, experience, projects, skills, education, certifications and languages.
It includes each section that retrieved evidence supports, and its section and
entry order is kept through the artifact and every exporter.

New runs use author template `cli-author-v28`. A resumed run keeps the exact
prompt and output ceiling it started with.

### Writing for the job

The job description, its requirements and its responsibilities are employer
context, never candidate facts. The author:

- opens the summary with a one-line headline of the candidate's own supported
  titles and the strongest skill areas the job asks for, never the target title
  as a held role;
- adds a **Core areas** section (kind `alignment`) after the summary, with three
  to five grounded items that answer the job's main requirements, labelled only
  with words the cited evidence contains;
- leads each role with its most relevant content and shortens unrelated detail,
  while keeping every role, its title, employer and dates, and the chronology;
- sizes each role and project by how much the job values its evidence, up to
  six bullets, and gives each project inside a grouping role, such as
  independent work, its own line and bullets, written once (`cli-author-v18`);
- writes the summary as full sentences and keeps caveats such as "staging" or
  "not in production" out of a role's context line (`cli-author-v19`);
- writes an approved project card as one Projects line with cited bullets,
  with the card's link only when the card is public, and uses the card's
  counts exactly (`cli-author-v20`);
- writes registrations, licences and trade cards in a **Registrations and
  licences** section and voluntary work in a **Volunteering** section, takes
  its examples from several fields, and keeps acronyms as the evidence writes
  them (`cli-author-v21`, #3090);
- names only employers, known companies, technologies and qualifications in
  the summary and Core areas, describes the candidate's own projects there in
  plain words, and names a project only in Experience or Projects
  (`cli-author-v22`, #3160);
- when the run has a CV selection, includes every must-include entry in its
  role and should-include entries as room allows, written from and cited to
  the evidence that states them; the selection says what to include, never
  what is true (`cli-author-v23`, #3570);
- in a revision, answers every accepted blocking finding: an accomplishment a
  finding says the CV left out is stated in the next version when the evidence
  supports it, the patch is sized by those findings, and the summary, headline
  and core areas carry no status caveat that undercuts the work
  (`cli-author-v24`, #3704);
- states each length and layout limit once, says the grounding rules come
  first once, and states its real output room instead of asking to stay
  "comfortably below the cap" (`cli-author-v25`, #3732);
- in a revision, reads `draftLength`, the draft's word count against the 1,700
  words a two-page CV holds: above that room the revision ends shorter than it
  started, cutting the blocks least relevant to the job and never a finding's
  answer; and states a limited scope in positive words, such as "on staging",
  with no clause about what is not built or not live (`cli-author-v26`, #3764);
- in a request that only shortens, reads `pageFit`, the lines a revised CV
  runs past its page target and each block's lines, and deletes or shortens
  the blocks least relevant to the job; every other request keeps version 26's
  prompt (`cli-author-v27`, #3772);
- plans from the run's CV selection when there is one; drafting and revision
  keep version 27's prompt (`cli-author-v28`, #3792);
- never repeats a caveat from the evidence that undercuts the work, such as
  invented or sample data, a fixture or a feature kept disabled, in any line
  (`cli-author-v29`, #3927); new runs no longer use it, because its first
  review replaced a caveat with an overstatement (#3933);
- lists the skills and certifications the job asks for first.

A writing policy's section order or emphasis overrides this guidance.

### Document language

A run writes in its context's `language`: the application's own language, or
the workspace's. For any language but English, each author call adds one
sentence at the end of its own instructions, after the run-stable prefix. The
sentence asks for the language's conventions, keeps names as the sources write
them, and asks for faithful translation of facts from other languages. The
cover letter, interview questions and career interviewer add the same
sentence (`packages/application/src/document-language-instruction.ts`).
English prompts are unchanged, so English runs keep their prompt versions and
cached prefixes.

The deterministic writing checks follow the draft's language. Third-person
narration and bullets left on a connector are checked in English and French;
other languages check only trailing punctuation. Numbers written in French
words ("cinq ans") must be supported by a cited fact, as English ones are.

### Each part of the CV has one job

- **Experience and Projects** carry the detail of each fact. A role's
  achievements and leadership stay in its entry.
- **Summary:** two to three sentences in new words, never a restated bullet: the
  role and level the evidence supports, the strongest proof, and the focus.
- **Core areas** group evidence from several roles under one theme the job asks
  for. A theme with a single example is left to Experience, and each label
  names the content it heads.
- **Skills, Education and Certifications** are `Label: items` paragraphs grouped
  by theme, never bullets, with label words from cited evidence.

### Shape of each role

- **Per role or project:** a role line, a context paragraph of 1 to 3 lines
  (what it was, scope, team, stack), then bullets of about 30 to 70 words,
  sized by how much the job values the role: up to 6 for a role that proves
  the job's central themes, 0 to 2 for an older or less relevant one.
- **One statement per bullet.** Each bullet states one achievement; separate
  facts are never joined with semicolons, and short bullets are never stacked.
- **Whole CV:** never more than 6 bullets in a row.
- **Professional prose.** The author rewrites supported sentences into
  candidate-focused prose and action-led bullets. It keeps documented limits,
  such as production versus staging or credential status, and never copies
  source notes, status reports, reviewer comments or third-person narration.
- **No negatives or repeats:** no statement about work not done, and no
  repeated sentence.

### Length and page target

Length follows the writing policy's `Page target`. A one-page CV is a shorter
text, not the same text printed smaller.

|                     | Two pages, or no target                             | One page                                                                        |
| ------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| Summary             | 2 to 3 sentences                                    | 2 to 3 lines                                                                    |
| Bullets             | About 16 to 20, roughly 1,400 to 1,700 words in all | 6 to 9, at most 3 per role, only for the 2 or 3 most relevant roles             |
| Other roles         | Full entries                                        | Role line and a one-line context paragraph                                      |
| Labelled paragraphs | As needed                                           | 2 or 3 in Core areas; one or two lines for Skills, Education and Certifications |

Every role keeps its title, employer and dates at any length. When the evidence
holds more job-relevant achievements than fit, the author keeps the
achievements and cuts detail. The output-budget sentence asks the author to
avoid redundancy, never to drop supported accomplishments to save tokens.

When an export names no template, a one-page run is drawn with Compact and any
other with Modern, so the layout matches the length the author wrote to.

### Header and placeholders

The header copies the name and contact details the cited evidence states. From
`cli-author-v22` (#3296), a top-level heading that names a person is the
candidate's name, and a contact field the evidence lacks is left out when
other details exist.

Placeholders appear only when nothing exists to fill them: `[Your name]` when
the evidence holds no name, and `[Email]`, `[Phone]` and `[City]` when it holds
no contact details at all. They are missing-data notices with no claims. Claim
coverage accepts them only in a header section, and no value is ever invented. See `missing-cv-header` under
[quality warnings](#deterministic-quality-warnings).

### Inputs on a revision

- **Requirement coverage.** The author receives the critic's judged coverage of
  the draft as `requirementCoverage`: each requirement's verdict, rationale and
  covering block ids. It adds content for an uncovered requirement only when the
  evidence supports it, and keeps covering blocks unless an accepted finding
  needs a change.
- **Candidate directions.** With **Request revision**, the candidate can give up
  to 1,000 characters of direction for the next round
  (`candidateDirection.instructions`). The author follows them for selection,
  emphasis, order, omission and framing within the retrieved evidence. They are
  instructions, not evidence: grounding still rejects a fact they add.
- **Repeated facts.** For a `repeated-fact` finding, the author keeps the fact in
  one section and removes or rewrites the others, unless the candidate rejected
  that finding.

The next critic receives the same direction text, with a rule not to flag a
requested change as a defect; it still reports unsupported claims. A direction
is stored for its round only, recorded as a revision decision and with the
round's `run.author-input` event, and shown in Run details. A run that started
before directions existed refuses one rather than ignoring it.

### Plan call output cap

A plan call sends its model profile's output budget. A run without a profile
sends 16,384 tokens: the plan is about 1,200 tokens, and a writer that thinks
first can spend 3,000 more. The
[plan output check](../evaluation/plan-output-check.md) measures it.

### Run record

`GET /v1/workspaces/:workspaceId/runs/:runId/record` returns what a run
recorded about how it worked (#3391). It reads run history and records nothing.

| Part               | Content                                                                        | When absent                               |
| ------------------ | ------------------------------------------------------------------------------ | ----------------------------------------- |
| `applicationPlan`  | The plan the draft followed, its review and whether it was revised             | `null` for a run that did not plan        |
| `rounds`           | Every round in order, each with its findings and the person's decision on each | A finding without a decision is `pending` |
| `promptVersions`   | The writer's and the critic's prompt versions                                  | `null` without a recorded context         |
| `writerCalls`      | Every writer call in order, with its round, status and content-free sizes      | Sizes absent on runs that predate them    |
| `cvSelection`      | The CV selection from the ledger, or why the run has none (#3544)              | Absent when the selection step was off    |
| `inputFingerprint` | A hash per part of the run's context, the model settings and each call's size  | Absent without a recorded context         |

A round holds the findings of its own critique only: a round whose revision
failed or is pending has none until its critic answers. The run's current
round reports the run's state, and a round that a later one followed reports
`revised`.

`inputFingerprint` compares two runs part by part without reading their
material. Two runs with the same hash for a context part were given the same
content for it. It also states each model's prompt version, profile, effort,
thinking mode and output limit, and lists every call's token counts with the
count and hash of the evidence chunks it was sent.

Each writer call carries counts only, never draft text (#3418):

- `draftSizes`, on a completed full proposal: the proposed sections and blocks,
  what grounding kept, removed or shortened, the required sections left out, and
  whether the call revised a rejected proposal.
- `diagnosticCounts`, on a rejected response: its issue counts, plus
  `proposed_sections` and `proposed_blocks` for the proposal's size.
- `revisionMode`, on a revision: `patch`, `full` or `patch-fallback`.

Comparing a rejected call's `proposed_blocks` with the next call's `keptBlocks`
shows whether a retry wrote a much shorter draft.

Each round keeps its own critique findings, also on autopilot, where several
rounds run before anything is saved (#3472). A round's findings are taken from
the snapshot saved as its revision began. Runs saved before this change may show
findings for their last round only.

Whoever can read the run can read its record. An agent token cannot: the route
is people only. An unknown run, or a run of another workspace, answers 404.

### Findings report

`GET /v1/workspaces/:workspaceId/runs/:runId/findings-report` returns a run's
findings report at any moment of the run (#3421): running, paused or done. It
is built from the run record, the run's coverage and its requirement-evidence
map, and records nothing.

| `format`         | Content                                                                           | Use                          |
| ---------------- | --------------------------------------------------------------------------------- | ---------------------------- |
| `json` (default) | The full report, schema `FindingsReport` in `@draft-loop/schemas/findings-report` | Tools and agents             |
| `markdown`       | Summary, coverage, rounds and each round's findings as tables                     | Reading, pasting into a chat |
| `csv`            | One row per finding per round                                                     | A spreadsheet                |

The summary counts the latest round with findings, as the Findings tab does.
A finding with severity `error` counts as blocking (#3470).
Each finding says whether it is `new` or `carried` from the round before.
Findings are matched by the text and the place they point to, because every
draft gets new ids. A round counts the earlier findings it no longer raises, and
those among them whose text is unchanged (#4178): the reviewer passed over them,
which is not a correction. `followUp` says it for each finding: `raised-again`,
`text-changed`, `text-unchanged`, or `not-raised` when no text can be compared. Evidence is named by source and
line range only: the report holds no draft text and no evidence excerpt. CSV
fields that start like a formula are prefixed with `'`.

`summary.coverage` counts covered requirements and responsibilities apart
(#4170). Relevance is scored on the requirements only; a run that checked no
responsibilities has one count. The Coverage tab says the same.

`cvSelection` names the run's selection by reference (#3544): ledger entry ids,
role subject ids in CV order, each entry's tier, the requirements it answers
and its reason, or why the run has none. Entry words stay in the ledger, which
an agent reads with `get_accomplishment_ledger`. The Markdown form adds a
"CV selection" table; CSV leaves it out.

On the web, **Download report** on the Findings tab saves the same report in
any format (#3423). Its **Everything for analysis** choice saves
`GET .../runs/:runId/analysis`, a zip with the report in all three formats,
every draft version the writer produced (`drafts/vN.md`, marked as not
approved, without the person's edits) and what changed between consecutive
versions (`changes/vA-to-vB.diff`, block by block) (#3426). The zip holds draft
text, so it stays people only. An agent reads it with `get_findings_report` under the
`review:read` scope (#3424), as JSON or Markdown.

### Evidence sent to each call

Each plan, writer and critic call appends a `run.call-evidence` event to run
history (#3386). It holds references only, never evidence text.

| Field                           | Meaning                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------- |
| `call`, `role`, `round`         | `plan`, `writer` or `critic`, the model that made it, and the round; the plan step has no round |
| `sources[].sourceId`, `version` | One pinned source version: its hashed id and version checksum                                   |
| `sources[].itemIds`             | The chunks and profile facts sent from that version                                             |
| `sources[].whole`, `itemCount`  | On a full-source run: the whole version was sent, so ids are not listed                         |

A profile fact's id is derived from its profile id, profile version and fact
id, and it sits under the source version its quote cites. The counts in
`run.author-input` are unchanged. A failed write never fails the call.

### Output ceiling

`cli-author-v17` and later state and send a 32,768-token ceiling for the structured
proposal, including repeated claim text and JSON overhead. It is a ceiling, not
a target, so it allows more output and possibly higher cost, but it changes no
reasoning effort, model choice, critique, grounding or approval.

A model profile with a larger output cap, such as the Standard author's 64,000
tokens, states and sends its own cap instead (#1966).

### Author prompt versions

| Version | What it added                                           | Output ceiling | Issue |
| ------- | ------------------------------------------------------- | -------------- | ----- |
| v1, v2  | First prompts                                           | 8,192          |       |
| v3      | Compact schema-only JSON                                | 16,384         |       |
| v4, v5  | Output ceiling raised                                   | 32,768         |       |
| v6      | Concise professional prose                              | 32,768         |       |
| v7      | Writing for the job, Core areas                         | 32,768         |       |
| v8      | Requirement coverage input on revisions                 | 32,768         |       |
| v9      | Candidate directions                                    | 32,768         |       |
| v10     | Targeted revisions (patches)                            | 32,768         | #1112 |
| v11     | Application plan                                        | 32,768         | #1304 |
| v12     | Fuller bullets, labelled Core areas (superseded by v13) | 32,768         | #1338 |
| v13     | Context paragraphs and labelled lines                   | 32,768         | #1341 |
| v14     | Length by page target                                   | 32,768         | #1364 |
| v15     | Each part of the CV has one job                         | 32,768         | #1860 |
| v16     | One statement per bullet, placeholder header            | 32,768         | #1875 |
| v17     | Full first draft at two-page length                     | 32,768         | #1971 |

## Grounding checks

Before a proposal becomes an artifact, the application checks every
substantive claim against its cited evidence. These checks never pass
ungrounded content.

### Claims and block text

- **Added citations.** Before the check, the app adds at most three passages for
  each date, number or name of a claim, whole-word matches first. It adds every
  passage that holds one only when the three leave a check failing.
- **Claims.** A claim with no evidence, an unrelated citation, or a changed exact
  value (dates, metrics, credentials, links, employers, multi-word titles) is
  rejected. Protected multi-word values must stay within one cited chunk.
- **Block text outside claims** fails with the content-free
  `substantive_text_uncovered` diagnostic when:
  - an uncovered content word appears in no retrieved chunk (a short closed list
    of function words is exempt);
  - a protected value is not supported by the chunks its claims cite;
  - a date range is not stated with the same start and end in one cited chunk;
  - a capitalised single-word name appears in no retrieved chunk.
- **Exempt:** headings, labels and explicit missing-data notices. Wording built
  only from function words and evidence words is left to the critic and the
  candidate.
- **Sections.** Empty sections and unavailable placeholders are rejected when the
  supplied evidence establishes content; a missing individual detail may stay
  explicit.

### When some blocks fail

One failing block does not discard the whole draft. When every failure is
confined to individual blocks, the draft keeps the blocks that pass:

- a failing claim is first checked against every passage its own line cites. It
  stays, cited to those passages, when they support it under the same rules;
- a claim that still fails is cut out of the line. A line with no claim left, or
  with a failing date range in its text, is removed, and so is a section left
  with no blocks;
- a block whose claims pass but whose other text fails loses only the wording
  the cited passages do not support;
- a shortened line is cut from the writer's own text, so what stays keeps its
  order and punctuation, with no new wording. A shortened block that would open
  mid-sentence, with a lower-case word or joining punctuation, is removed
  instead (#3473);
- a line left ending on a comma or semicolon loses that mark, and the "Core
  areas" title takes the document's language, and a French CV writes its months
  and date ranges in French
  (`packages/application/src/author-finished-text.ts`);
- the kept draft is checked again with the same rules, and carries one
  content-free `ungrounded-author-content-dropped` warning with the counts.

Work the source calls unfinished keeps that status (#4165,
`packages/application/src/author-unfinished-work.ts`). After every draft and
revision, and after the app's own lines and cuts, each line is compared with the
passages it cites:

- the piece of work it matches is marked in progress or planned: a short label in
  the CV's language follows it, such as "(in progress)" or "(en cours)";
- the passages leave it open, for example because finished work fits the line as
  well: the draft carries an `unfinished-work-unclear` warning and no label.

A mark counts only as a status, in brackets, after a dash or as what a sentence
says of its subject. A heading's mark covers the lines under it. A status alone
on its line speaks of the whole project and labels nothing.

An imported certification that has expired stays in the CV and says so (#4246,
`packages/application/src/expired-certifications.ts`). The check wraps the author
step, so it covers the drafting step and the writing loop alike. What it does with each
line is in [Certifications from your files](../features/certifications.md#expiry).

A job header that fails these checks is never just removed, because its lines
would then stand under the job above
(`packages/application/src/author-lost-role-headers.ts`, #4083). The first of
these that applies is used:

1. The header is written from the reviewed profile, citing retrieved passages,
   when that line passes the same checks.
2. The profile's role line, citing the candidate's own sources, goes above the
   lines. A revision's base keeps it there.
3. The lines are left out, and a blocking `experience-role-lines-left-out`
   finding asks for a revision.

An `experience-role-line-replaced` warning counts the headers written this way.

A required section the author's own proposal leaves out, although the evidence
supports it, does not fail the step. The draft is kept and carries one blocking
`required-section-evidence-omitted` finding for each such section. A targeted
revision cannot add a section, so that draft is revised as a full proposal.
When a block repair empties a required Education, Skills, Certifications or
Languages section, which the app can rebuild, the section is handled the same way
(#3941). So is any other required section but Experience on a first draft or a
retry, where refusing would lose the whole draft for one section (#4005). A
revision's first attempt still fails, because the draft it revises stands.

A retry after a rejected proposal is compared with that proposal (#3416). When
the rejected proposal had at least 6 blocks and the retry keeps fewer than half
of them, the draft carries one blocking `thin-draft` finding with both counts.
The comparison needs the rejected proposal in process memory, so it is skipped
after a restart.

Every dated role of the run's reviewed profile appears in Experience (#3483).
After each draft, full or patched, the author step reads the role frame and
adds one blocking `experience-role-missing` finding for each dated role that no
Experience block names. A role is named by every word of its employer, legal
suffixes aside, or of its title when the profile gives no employer. Undated
roles are skipped, and so is an employer the candidate's instructions name,
since the words cannot say whether they asked to drop it. A run without a
pinned profile, or whose profile cannot be read, checks nothing.

Several documents can state one job, each in its own words. The role frame
(`packages/application/src/role-frame-jobs.ts`, #4064) gives a less complete
statement the title, employer and dates of the only fuller one it agrees with,
so the CV shows that job once and work filed under either statement stands
there. Two titles, other dates, or a statement that fits several jobs stay
apart.

A profile can file a sentence beside a name, such as "Northwind was an online
bookshop" as an employer. The frame takes the first value that reads as a name,
and a value with a conjugated verb is never a job title.

Every must-include entry of the run's CV selection appears in the draft (#3572).
After each draft, an entry the draft does not carry is a blocking
`selection-entry-missing` finding naming the accomplishment, so the automatic
revision restores it before the candidate reviews the draft. A block carries
an entry when it holds most of the words of the entry's action, or a fair
share of them while citing the entry's own excerpt; a shared cited chunk alone
never counts (#3571). Word overlap alone is not proof (#3783): the matcher
tells four cases apart, without a model call.

| Presence     | When                                                                             | Carried |
| ------------ | -------------------------------------------------------------------------------- | ------- |
| `verified`   | Fair share of the words, the action's numbers, and a citation of its own excerpt | Yes     |
| `possible`   | Most of the words, but no such citation, or a number of the action is missing    | Yes     |
| `unresolved` | A citation of its excerpt in other words, as in a translation                    | No      |
| `absent`     | None of these                                                                    | No      |

A block that denies the action, or that sits under another role's header line,
gives no credit. With a selection of at least 6 kept entries, a draft
carrying fewer than half of them also gets the blocking `thin-draft` finding,
with counts only (#3573); a draft gets one `thin-draft` finding at most.
Kept entries that say the same accomplishment count once, and a draft over its
page target never gets `thin-draft` (#3835).

The author step still fails with the original diagnostics when a failure is not
confined to a block, such as a repair emptying Experience, or when no section
would remain.

The findings a step raises on its own draft are saved with the finished step, so
a run that resumes after a restart keeps them (#4005).

### Dates and employers

- **Date ranges,** in claims or block text and even when split across separately
  covered claims, must appear as one complete range in one cited chunk.
  Separate endpoints or ranges never combine into support.
- **Employer-first headers** (pipe-delimited experience headers) also need the
  employer and each stated range together on one cited source line. A line right
  below the employer's that opens with the dates counts too, when the
  employer's line states no range (#4006). Other separate employer and
  career-wide date statements, even in one chunk, do not establish the link.

Date formats and year-only equivalence are accepted. The check infers no
aliases and does not verify employment, including when one line names several
employers.

### Names, technologies and phrases

Grounding protects names exactly, with a few closed grammar rules so that normal
CV phrasing can pass. Each rule still needs every name it separates to be in the
cited evidence.

- **Action plus technology.** `Built TypeScript tools` is read as an action plus
  the protected name `TypeScript`. This needs a known opening past-tense verb,
  one acronym or mixed-case name, and a known software-object noun (including
  `proxy` and `proxies`).
- **Reordered title-case phrases.** Other capitalized multi-word values pass
  lexical grounding only when every whole-word component is in the same cited
  chunk and two of them are adjacent there. Components never combine across
  chunks or match as substrings, and the critic still judges the meaning.
- **Software descriptions.** In explicit software grammar, phrases such as an MVP
  API, a Solidity/Foundry EVM protocol, generated language proxies
  (`generating Java and Python FLUXRPC proxies`, also with `producing`), or
  replacing a Haskell-based DSL get component checks. A language modifier
  before a platform name yields two protected names, and a claim-start label
  ending in `MVP:` keeps both the project name and the stage.
- **Appositives and employers.** `Built <name>, a Java Model-Driven Engineering
tool` separates the product, language and descriptor. A sentence opening
  `At <Employer>, <lowercase action> ...` with one capitalized token protects
  that employer name only in that exact structure.
- **Technical names in French or in the plural.** `API REST` passes from
  `REST APIs`, `Serveur MCP` from `MCP server` and `WebSockets` from
  `WebSocket`. The words must be neighbours in one sentence of one cited chunk,
  and one of them must be an acronym or a mixed-case name.
- **Acronyms.** An acronym passes only as a name of its own in the source: a
  word, a plural, a part of a hyphenated or mixed-case name (`SQL` in
  `PostgreSQL`), its French or English counterpart (`IA` and `AI`), or its
  spelled-out form. Letters inside a word, such as `CI` in `social`, do not
  count.
- **Whole tokens.** A standalone mixed-case name needs whole-token support:
  `SuperTypeScript` cannot support `TypeScript`.

Employer names, titles, linking statements and ambiguous names keep full-name
protection. Numbers, dates, URLs and emails stay exact. Headings, contact
fields and skills or tool lists keep their exact-copy instructions. None of
these rules adds fuzzy matching or proves what a composed phrase means.

### Experience statements, phones and references

- **Experience statements.** `No GraphQL experience` and `GraphQL experience`, for
  one acronym or mixed-case technology, keep both the technology and whether
  experience is present. A cited source must state the same thing, directly or
  in an `Experience:` or `No experience:` list. Missing evidence is never
  evidence of no experience, and conflicting, qualified or partial matches do
  not qualify.
- **Phone numbers.** A standalone international phone claim needs its complete
  literal in one cited chunk; digit groups never combine across chunks.
- **Section references.** A terminal `; see <section>.` is navigation only when
  the exact target is configured and present. Everything before it is still
  checked.

### Retrying after a rejection

After a validation rejection, the next author attempt for the same run and
round in the same process revises its rejected proposal instead of starting
over. Its `revision` input holds the rejected proposal and a report of at most
16 items: each issue's path and code, the offending text, and the specific
problems, such as unsupported values or a date range beside the ranges the
evidence states.

The report quotes candidate content, so it goes only to the author provider
and stays in bounded process memory. Run history, diagnostics, retry feedback
and captures stay content-free. After a restart, retries use the content-free
retry feedback alone.

### Diagnostic captures

Two local captures help investigate failures. Both are off by default, have no
CLI flag or screen control, need a caller-chosen parent directory that already
exists, and never trigger a provider call or change retry behaviour. On POSIX,
directories are mode `0700` and files `0600`; the caller owns retention and
deletion.

| Capture                       | Option                             | What it writes                                                                                                                                                                                  |
| ----------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rejected author proposal      | `authorProposalCaptureDirectory`   | A new private folder with `replay.json`: the proposal, the exact `buildAuthorArtifact` inputs, provider and model identity, and sanitized diagnostics. Existing captures are never overwritten. |
| Unknown Claude error category | `localClaudeCategoryCaptureParent` | A `categories.json` file in an unpredictable private folder, holding only an unrecognized `subtype` or `terminal_reason` string (at most 128 bytes, or nothing).                                |

- **Proposal captures hold sensitive candidate material and paths,** so keep
  them outside shared repositories. Replay one by passing its
  `validationInputs` to `buildAuthorArtifact`, or summarize a folder with the
  content-free `capture-report` command in the
  [pilot protocol](../evaluation/pilot-protocol.md). Transport errors and
  token-budget rejections happen earlier and are not captured.
- **Category captures exclude everything else:** stop reasons, provider prose,
  prompts, outputs, session and usage data, paths, URLs, credentials and
  environment values. They apply only to Anthropic user-session adapters built
  for run execution.
- **Only a fixed success or failure code** joins the normal diagnostics. The
  original error code, message, status, retryability and failure stage are
  never changed.

The category allowlist knows Claude's `api_error` terminal reason and the
`success` subtype, including a result still marked `is_error: true`. A
structured `api_error` with no numeric API status is a retryable transient
failure with a generic message; with a status, the status mapping wins.

## Requirement coverage

Validation and readiness decide whether a block covers a requirement with one
shared block-local matcher in `packages/validation`.

- **The half-token rule.** At least half of a requirement's distinct meaningful
  tokens, and at least one, must appear within one artifact block.
- **Never pooled.** Matches never combine across blocks or sections, and section
  titles and claim-only text do not count.
- **Literal tokens.** Inflected forms are distinct: `implement` does not match
  `implemented`. A block can restate a requirement in another form and still
  fall short.
- **Gaps win.** An explicit gap overrides a match. Priority weights and rubric
  thresholds are not changed by this matcher.

Three closed rules refine the match, below. None infers negation, credential
equivalence or meaning. Stored contexts and scores are never rewritten, so a
new evaluation can give a different result.

### Degree coverage

A standalone requirement of the form `[a] <subject> [or <subject>] degree
[preferred|required]` uses a closed degree rule instead of lexical overlap. The
subjects are `computer science` (also hyphenated) and `quantitative`, and
either alternative is enough.

- **Per clause.** A block is split on `;` and on a sentence-final `.`, never on
  commas, because credentials use commas for specialization and years. One
  clause must state a permitted attained degree on its own:
  `MSc in Computer Science; training in software architecture.` qualifies.
- **No rescue.** An uncertain clause is never rescued by a neighbour:
  `Pursuing an MSc in Computer Science; interested in secure development` does
  not qualify.
- **Status clauses stay attached.** A following clause with a status term and no
  topic of its own, such as `; not completed` or `; expected 2027`, belongs to
  the credential beside it, exactly like `, not completed`.
- **Accepted form.** An optional `earned`, `completed` or `holds` and article,
  then a credential (BS/BSc, MS/MSc, PhD, Bachelor/Master of Science, Doctor of
  Philosophy, bachelor's/master's/doctoral degree, or degree), then `in` and a
  permitted subject. A comma-separated specialization and year or year range may
  follow. Case, whitespace, typographic apostrophes and the hyphen are
  normalized.
- **Refused.** Negated, coursework-only or status-qualified entries (expected,
  incomplete, candidate, honorary, revoked) are not attained degrees, and a
  recognized requirement that fails this rule cannot fall back to lexical
  overlap.

Mathematics and other subjects are not classified as quantitative. Dotted
abbreviations, free-form credential prose, degree-level requirements and
subject equivalence are outside the rule. This is text matching, not credential
verification.

### Permitted alternatives

A requirement that lists alternatives is matched once per alternative, so
listing more alternatives never makes it harder to satisfy. `Experience with
Prometheus, OpenTelemetry, or Datadog.` is covered by a block naming one of
them.

- **Conditions stay in every branch.** `Production experience with Prometheus or
OpenTelemetry.` still needs production wording in the same block, and one
  block must satisfy the half-token rule for one branch on its own.
- **Closed grammar.** It reads `A or B` and comma lists ending in `or`, with up
  to five single-word alternatives and exactly one `or`.
- **Not recognized,** so matched as usual: compound `and` conditions, `and/or`,
  several enumerations, and multi-word alternatives such as `Google Cloud or
AWS`. A capitalized word beside the list is read as a possible multi-word
  alternative and stops the rule.

### Organisation-maturity qualifiers

When a requirement states an organisation-maturity qualifier, the block that
matches it must state it too. `Early-stage startup experience.` is not covered
by `Built internal tools at a 40-person startup.`

- **Closed vocabulary:** early stage, seed stage, pre-seed, series A/B/C, growth
  stage, late stage, scale-up and startup stage, with hyphen, spacing and case
  variants. On its own, `startup` is a type of organisation, not a qualifier.
- **Never inferred** from headcount, funding or organisation type, and never
  taken from a neighbouring block.
- **Per branch.** `Early-stage or growth-stage experience.` is covered by either
  stage. When the alternatives rule cannot split a requirement, every qualifier
  is required: `Series A or Series B experience.` stays uncovered by a block
  naming one series, a known conservative false negative.

### Coverage across revisions

After a revision, the orchestrator checks that covered requirements stay
covered:

- **`coverage-block-dropped`:** none of a covered requirement's cited blocks
  survives the revision, by id or identical text. Rewording a covering block
  also raises it, and a later critic judgement of covered clears it.
- **`coverage-lost`:** a requirement covered in the previous round, on any
  basis, is uncovered or only possibly covered after this round's critique,
  unless the revision already reported it as dropped (#1861). When the critic
  judges it uncovered, the finding is blocking and is raised even after a
  dropped-block warning, so a revision cannot lose a requirement unannounced
  (#3582). It stays a warning when the revision kept every block the previous
  critique cited for it, word for word: then only the verdict changed (#3929).
- **`selection-entry-lost`:** a kept entry of the run's CV selection that the
  previous version carried is missing from the revision. It is blocking and
  names the accomplishment, unless it is already a `selection-entry-missing`
  finding (#3582).

`coverage-block-dropped` is a warning. Both requirement findings are
content-free and name the requirement id.

### When a coverage miss blocks approval

A token-match miss on a critical requirement blocks approval only when the
critic also reports the gap: an uncovered verdict, an `emphasis-theme-gap`
finding, or its own coverage finding about it (#1789). Emphasis advice
(`emphasis-theme-buried`, `emphasis-order`, `emphasis-padding`) says the
requirement is supported, so it never confirms a gap (#1872). Otherwise the
miss stays a warning.

## How the critic reviews a draft

Each round, the critic model makes two kinds of call at the same time: an
omission check and the critique. Both return structured findings, never a
rewritten CV, and the critic execution record sums the tokens and cost of every
call.

```mermaid
flowchart LR
  draft[Draft CV] --> check["Omission check<br/>slices of up to 32 chunks"]
  draft --> critique["Critique<br/>claims, editorial, emphasis"]
  check --> findings[Structured findings]
  critique --> findings
  findings --> gate{Any blocking<br/>finding?}
  gate -->|yes| revise[Revision round]
  gate -->|no| ready[Awaiting approval]
```

### The critique

The critique reviews the draft three ways, and a fourth for a CV not in English:

| Review    | What it asks                                                                                                                                                              | Finding codes                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Claims    | Is each claim supported by its cited evidence, with the right attribution, work maturity and credential scope? Does the CV omit a dated employment gap the sources state? | Factuality findings; a coverage warning with the source id for an omitted gap                           |
| Editorial | Is the CV ready to send?                                                                                                                                                  | `editorial-source-note`, `editorial-fragment`, `editorial-negative-aside`, `editorial-missing-evidence` |
| Emphasis  | Does the CV lead with the job's central themes?                                                                                                                           | `emphasis-theme-buried`, `emphasis-padding`, `emphasis-order`, `emphasis-theme-gap`                     |
| Language  | For a CV not in English: is it all in its language, and does each translated claim stay within its source?                                                                | `language` (warning), `translation-fidelity` (factuality error)                                         |

The language review is added only for a document language other than English
(#2319). It follows the run's cached prefix as a call instruction, so English
runs keep the critic prompt unchanged. The critic reads each cited source in its
own language, and the review shows sources as written.

The editorial codes mean:

- `editorial-source-note`: a copied source note, commentary about the sources or
  the job search, or third-person narration about the candidate;
- `editorial-fragment`: a fragment or semicolon-stitched evidence quotes;
- `editorial-negative-aside`: an aside that undercuts an accomplishment instead
  of stating a real limit once;
- `editorial-missing-evidence`: a requirement a retrieved chunk clearly supports
  but the CV does not show, with the chunk id.

The emphasis codes each name one move and the theme or requirement it serves:

- `emphasis-theme-buried`: expand a supported central theme, or move it into the
  summary or core areas;
- `emphasis-padding`: compress or drop content the job does not ask for;
- `emphasis-order`: move supported, relevant content earlier;
- `emphasis-theme-gap`: a central theme the evidence does not support, reported
  as a gap, never as a move.

Rules that apply to the whole critique:

- **Never beyond the evidence.** The critic never asks for content the evidence
  does not support, uses no fixed technology list or outside verification, and
  never infers a gap from the spacing between roles or turns "no listed
  software work" into unemployment.
- **Emphasis findings are warnings.** The one exception is
  `emphasis-theme-buried`, an error when the job's top-priority theme is missing
  from the summary and core areas and the evidence supports it. The critic
  contract downgrades any other emphasis error to a warning.
- **A format slip costs one finding, not the critique.** The contract cuts a
  message over 400 characters, drops a malformed finding, and keeps errors
  first when the list passes 16. It refuses the critique only when no finding
  is valid.
- **Themes come from the plan,** or from the job's requirements and
  responsibilities weighted by priority and repetition when there is no plan.
- **Evidence arrives as a compact table** (`reference-table-v2`, #1986). A claim
  whose evidence is a retrieved chunk's whole text, or at least 40 characters
  with a line locator, cites the chunk id (`ref-N`) instead of repeating the
  text, so the source is never sent twice. A line the app wrote from the
  career profile cites a source version, not lines, so it keeps its excerpt:
  a pointer showed the critic the whole chunk, and it judged the line against
  the chunk's other subject (#3949).

Accepted findings reach the author through the adjudicated revision, so a move
the author makes is still bound by the grounding rules.

### The omission check

The omission check finds supported accomplishments that the CV leaves out or
reduces to a bare mention (`critic-omission-check.ts`, instructions
`omission-check-v2`, or `omission-check-v3` from `cli-critic-v13`).

- **What it reads:** every retrieved chunk, in slices of at most 32, one guarded
  call per slice, with the CV's text (sections in order, bullets marked), every
  supported theme and the plan's cuts. From `cli-critic-v13`, a run with a CV
  selection also sends up to 40 usable ledger entries the draft does not carry,
  including those the selection cut, as theme-less `ledger:<id>` chunks opening
  with their role; an omission from one names that entry (#3583).
- **What counts:** an accomplishment from a chunk the plan cites for a theme, or
  from any other chunk when the check names the theme it serves.
- **What it returns:** at most twelve `coverage-omitted-accomplishment` findings
  per round, each with a short quote, the chunk id, the role, the theme and one
  move. They are merged once per chunk and accomplishment and replace any the
  critique reports.
- **What is dropped:** an accomplishment one CV line already states (#4074): the
  line holds at least 80% of the quote's significant words and every number in
  it. A line that denies it, one under another role and a skills list do not
  count, and a quote of fewer than five such words is always kept.
- **Their order:** on `cli-critic-v13`, the most job-relevant first (#3768):
  an accomplishment from a chunk a theme cites, then the theme's best
  requirement priority, then each slice's first answer before any slice's
  second, then retrieval rank. Earlier versions keep retrieval rank order.
- **What blocks:** the first three of a round's list are errors and the others
  are warnings (#3756). A long evidence base always holds more supported
  accomplishments than a CV has room for, so a longer blocking list never
  empties.
- **What never blocks:** an omission from a ledger entry the run's selection
  cut. It is a warning that says the selection set it aside (#3834), and it
  does not count toward the three.
- **What blocks after the first critique:** only the omissions that blocked in
  the last checked version (#3758). A later round's other omissions are
  warnings, so a revision that answers its blocking omissions ends with none.
  An omission matches by its ledger entry, or by its evidence chunk when its
  quoted accomplishment shares half of its significant words (#3760).
- **What it never asks for:** what the plan cuts, what the job does not ask for,
  or what the evidence does not state.

A blocking omission makes the round revise. One the author does not fix within
a revision pauses the run as a persisting finding instead of looping. On the
web, open omission warnings read "supported accomplishments left out".

The check and the critique run together (`critic-calls-together.ts`, #4131),
since neither reads the other's answer. Up to four slices run at once beside the
critique. The cost guard reserves each call's worst cost while it is in flight,
and a call that does not fit waits for the others to bill. When one call fails,
no new one starts, those in flight finish, and the error carries what they
billed. A run with no candidate chunks skips the check.

### Critic prompt versions

New runs use `cli-critic-v13`. A resumed run keeps the prompt and omission check
it started with.

| Version | What it added                                                                                       | Issue |
| ------- | --------------------------------------------------------------------------------------------------- | ----- |
| v1, v2  | Claim review                                                                                        |       |
| v3      | Dated employment gaps in the claim review                                                           |       |
| v4      | Editorial review                                                                                    |       |
| v5      | Job emphasis review                                                                                 |       |
| v6      | Compact evidence table                                                                              | #1986 |
| v7      | Omission review inside the critique                                                                 | #2026 |
| v8      | Omission review focused on theme-cited chunks                                                       | #2031 |
| v9      | Omission check as its own call, over theme-cited chunks                                             | #2039 |
| v10     | Check over every retrieved chunk; every omission blocks                                             | #2046 |
| v11     | Each finding names its claim, section or requirement in its own fields, so a revision can target it | #2232 |
| v12     | A role-neutral example in the employment-gap rule                                                   | #3090 |
| v13     | The omission check also reads the ledger entries the draft does not carry; three omissions block    | #3583 |

### Fallback critic

A server can name a fallback critic with `DRAFT_LOOP_CRITIC_FALLBACK=<company>:<model>`
([local server stack](../operations/local-server-stack.md)). After a provider error the
run cannot wait out (authentication, permission, quota, policy, or a transient error the
adapter already retried), the critic switches once to the fallback for the rest of the
job. It switches only when the candidate's consent covers the fallback's company.

Run details then says which critic replaced which, the error class and the round. It
warns when the fallback comes from the author's company, because the review is no
longer cross-company.

### Claude refusal fallback

When Claude declines a call, the Anthropic adapter can retry it once on a fallback
model with the same request. Claude may credit the declined call; the run's cost counts
both calls at their own rates.

Run details then names each declined call: its step and round, the model that declined,
the model that answered and the refusal's category. The fallback's answer is the call's
result, so the run needs nothing from the person.

A server turns it on with `DRAFT_LOOP_CLAUDE_REFUSAL_FALLBACK=<model>` on the worker
([local server stack](../operations/local-server-stack.md)). The worker refuses to start
unless the model is a Claude Haiku or Sonnet model with known rates that an author may fall
back to:

| Author              | Fallback          | Fallback rates per million tokens      |
| ------------------- | ----------------- | -------------------------------------- |
| `claude-sonnet-5-5` | `claude-sonnet-5` | $2 input, $10 output, $0.20 cache read |

No profile offers the fallback model, so no run can choose it. Its rates sit apart from
the model profile catalog, in `packages/application/src/unprofiled-model-pricing.ts`.

A call on any other author keeps failing a declined step. The fallback runs only on the
direct Claude route: the self-hosted `direct` routes, or the hosted route's opt-in Claude
API fallback. Claude on Vertex AI stays without it until a live check shows Vertex accepts
the fallback credit.

| Control                                              | Effect                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| Run budget and spend pool                            | Both calls count in the run's cost, so the run's budget bounds the retry |
| `{"refusalFallback":"off"}` in the model call switch | Stops the retry within a minute; other calls go on                       |
| `{"modelCalls":"paused"}` in the model call switch   | Pauses model calls and stops the retry                                   |

The worker reads the same switch secret as the API, `DRAFT_LOOP_MODEL_CALLS_SECRET`. A
secret it cannot read keeps the fallback on and logs a warning, as the API keeps calls
running.

## Deterministic quality warnings

Validators that need no model add these findings. They never block approval
unless the table says so.

| Code                             | Raised when                                                                                                                                                                                                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duplicate checks                 | A block or claim is duplicated, or a phrase of three or more words repeats back to back in one block, which usually means overlapping quotes were stitched                                                                                                                                                              |
| `editorial-source-note`          | A block calls the candidate "he", "she" or "the candidate", or says "labelled as such", so the warning does not depend on the critic                                                                                                                                                                                    |
| `editorial-fragment`             | A bullet opens with a lowercase letter (except a known name such as `iOS` or `npm`), ends on a dangling connector, or joins two statements of three or more words with a semicolon                                                                                                                                      |
| `editorial-negative-aside`       | A role's context line, the paragraph under its header, adds a status caveat such as "staging", "prototype" or "not in production" (#2908)                                                                                                                                                                               |
| `editorial-fragment` (summary)   | A summary paragraph is three or more short phrases joined by semicolons instead of sentences (#2908)                                                                                                                                                                                                                    |
| `editorial-project-name`         | The summary or Core areas names a project or product that the cited evidence gives only as a project title (a bold name, a `project` heading or a Projects line), and the draft never gives as an employer, skill or qualification; one warning per block (#3160)                                                       |
| `duplicate-content` (Core areas) | A Core areas line shares at least 70% of its content word pairs with an Experience or Projects bullet (#2908)                                                                                                                                                                                                           |
| `dense-bullet-series`            | More than 6 bullets in a row, a section of 4 or more one-line bullets, or two one-line bullets on adjacent lines, 15 words or fewer each; one warning per run of bullets, asking to expand an item or move it into the context paragraph, never to join facts with semicolons (#1874, #4187)                            |
| `repeated-fact`                  | The same fact is in more than one section: the shorter of two claims has at least four content words and the longer holds at least 80% of them, after dropping function words and endings (#1859)                                                                                                                       |
| `missing-cv-header`              | A CV with an experience section has no header or an empty one, or the header still shows placeholders (one finding per block, #1878). A warning during the loop, an **error at approval** (#1902): the candidate replaces the placeholders or overrides with a reason, and the export prints a `Header warning:` line   |
| `experience-out-of-order`        | An Experience role header ending in a `\| <date range>` segment ended later than the dated role listed above it, an ongoing role counting as newest; the same year without months on both sides is never judged. An **error**, so the revision reorders the roles (#3474)                                               |
| `unlabelled-skills-line`         | A Skills section has `Label: items` lines and a line without a label                                                                                                                                                                                                                                                    |
| `wrong-language`                 | A section of 80 or more characters clearly reads as another language than the artifact's `language`, by an offline function-word guess (#2318). An **error** when the whole draft's prose reads as that other language, a warning for a stray section; the header and short sections such as skill lists are left alone |

The CV shape checks (`missing-cv-header`, `unlabelled-skills-line`, #1862) do
not apply to letters or application answers.

## Revisions

A revision applies the findings the candidate or autopilot accepted, keeps the
rejected ones visible, and proves structurally what changed.

```mermaid
flowchart LR
  report["Readiness report<br/>(findings)"] --> plan["Adjudication plan<br/>accept, reject or nuance"]
  plan --> patch["Author patch<br/>block edits"]
  patch --> apply["Apply locally,<br/>then grounding checks"]
  apply -->|rejected| full["Full-proposal<br/>revision"]
  apply --> trace["Revision trace<br/>diff and attribution"]
  full --> trace
  trace --> next["Next critic pass<br/>classifies findings"]
```

### Adjudication plan

`packages/schemas` owns the strict, versioned adjudication plan. It binds one
explicit `accept`, `reject` or `nuance` decision and a short rationale to every
finding of one readiness report, keeps only the finding metadata audit needs,
and derives whether a revision is required or a disagreement must stay visible.

`buildAuthorAdjudicationPlan` (`packages/orchestrator`) checks the report and
artifact identity, the target references, that every finding has a decision,
and the report order.

### Targeted revisions

A revision answers with block-level edits instead of a whole new proposal
(#1112). A full rewrite costs output tokens, can change blocks nobody flagged,
and can drop a line that covered a requirement. First drafts and retries after
a rejection still use the full proposal.

A revision skips the patch and asks for a full proposal when the draft misses
most of what it should hold (#3417). Any of these triggers it:

- a blocking `thin-draft` or `required-section-evidence-omitted` finding;
- more than half of at least 3 judged requirements are uncovered, leaving out
  an uncovered one that only the plan's gap themes hold: no rewrite can cover
  it (#4005);
- at least 3 `coverage-omitted-accomplishment` findings, and at least half as
  many as the draft has blocks.

- **The patch** is `{edits: [...]}`: each edit replaces, inserts or deletes one
  block, carries the complete new block for a replace or insert, and names the
  `findingIds` it addresses. Edits use the section and block ids of the
  `currentArtifact` the author received, which are unambiguous because a patch
  applies only to that exact artifact.
- **Applying.** The patch is expanded locally into a complete proposal: blocks no
  edit names are copied with their claims and evidence. The result goes through
  the same citation completion, grounding and validation as any proposal, and a
  deleted covering block still raises `coverage-block-dropped`.
- **What grounding may change.** Grounding may shorten a line the patch wrote,
  and the `ungrounded-author-content-dropped` warning counts it. It may not
  remove a block or change a line the patch did not name (#3948).
- **Missing sections.** A revision starts without the sections the app wrote,
  so a patched draft may lack a required section its base lacked when the app
  can write it again; the app then restores it. A section the patch empties,
  or one the app cannot write, still refuses the patch (#3948).
- **Finding ids.** An adjudicated revision's edits may name only accepted
  findings. An automatic round has no adjudication, so its edits' finding ids
  are ignored and recorded as empty instead of rejecting the edit (#2855).
  From `cli-author-v19`, the author treats every finding of an automatic
  round as accepted, quality warnings included (#2908).
- **Reading an edit.** The request's schema cannot say which members go with
  which operation, so an edit is read by its operation (#4072): a member that
  means nothing for it is cleared, and an insert without a section takes the
  one of the block it follows. An edit that still says nothing usable is left
  out and counted as dropped. A patch with no usable edit asks for a full
  proposal; the trace says `empty-patch` or `malformed-patch`.
- **Dropped edits.** When the whole patch fails, each edit is tried on its own
  (#2846). An edit fails when it names an unknown block, section or finding id,
  leaves a section empty, or grounding would remove its block. The
  edits that pass are applied together, and the content-free
  `revision-edits-dropped` warning counts the rest.
- **Repeated checks.** Trying edits and fitting pages checks almost the same draft
  many times. The answer for an unchanged line is kept in memory for as long as
  the revision's evidence is (`evidence-memo.ts`), so only changed lines are
  checked again.
- **Follow-up patches.** One request answers few findings whatever it is
  asked (#3714). After the first patch applies, the findings still open are
  asked again, 4 per request, against the draft the earlier patches made. At
  most 3 follow-up requests run.
  - _Adjudicated revision:_ the accepted findings no edit names are asked.
  - _Automatic round:_ every blocking finding is asked, because its edits name
    no finding (#3717). Warnings about a fact, such as an overstated scope or
    ownership, are asked after them (#3766). Wording warnings that quote the
    line to rewrite, such as a fragment, a copied career note or a repeated
    fact, come last (#3977). Other warnings are asked once, in the first
    request.
  - _Budget:_ no follow-up starts unless the run's remaining budget still holds
    twice the first patch's cost, so the critique that follows fits.
  - _End:_ the loop stops early when a request fails or cannot be used, or when
    an adjudicated request names none of its findings. The draft reached so far
    stands, and each request's tokens and cost are added to the revision's.
  - _Version:_ the round's revision is one version above the draft the round
    started from, whatever number of requests made it, so the run's history
    can follow the chain of drafts (#3953).
- **Page fit.** From `cli-author-v27` the revised draft is measured as its
  default export lays it out: Modern for a two-page or unset target, Compact
  for one page (#3772). The page count is the rendered PDF's, and it includes
  the role lines, sections and must-include lines the app will add (#4004).
  - _Request:_ past the target, one more patch request only shortens. It
    carries `pageFit`: the pages, the target, the lines to remove (the measured
    overflow plus 2) and each block's lines.
  - _Kept blocks:_ header lines, role header lines and text this revision
    wrote are marked `keep`; an edit to one is left out.
  - _Roles:_ no role is emptied (#3796). A role's only bullet, or its only
    line when it has no bullet, is marked `keep`. Where the deletes would take
    every bullet of a role, its first bullet stays.
  - _Used edits:_ a delete, or a replace by a shorter text. Inserts are left
    out, and the patch is used only when the laid-out height drops.
  - _Proof:_ a block that alone covers a critical or high requirement is
    marked `keep` (#3785). Edits that would uncover such a requirement are left
    out; a patch that still uncovers one is not used.
  - _Fewest cuts:_ when the patch brings the draft within its pages, every edit
    the fit does not need is given back, largest block first.
  - _Limits:_ at most 2 requests, under the follow-up patches' budget rule. A
    request that fails or cannot be used ends the loop; its cost is added.
  - _Warning:_ a draft still past its target gets a `page-target-exceeded`
    warning. A first draft and a full-proposal revision get the warning but no
    shortening request.
- **Fallback.** Malformed JSON, an unmappable evidence reference, no edit that
  passes on its own, or passing edits that still fail together (for example two
  edits to one block) reject the patch. The agent then asks for a
  full-proposal revision in the same attempt and sums both calls' tokens and
  cost.

The mode is stored on the revision execution as `revisionMode`: `patch`, `full`
or `patch-fallback`. The run trace's revision span also carries
`draftloop.revision.mode`, the code of the check that rejected a patch in
`draftloop.revision.patch_rejection`, and `draftloop.revision.dropped_edits`.

### Revision trace

`diffArtifacts` and `traceAdjudicatedRevision` in `packages/artifacts` build the
trace. It needs a distinct next artifact version linked to its parent, records
claim, section and artifact diff ids, and marks an accepted effect verified only
when the diff proves it.

- **Missing effects.** Evidence, requirement and rubric effects stay missing
  unless an explicit, bounded override records a rationale. A trace is valid
  only when no accepted effect is missing.
- **Overrides.** A direct effect wins and stays `verified` even with an override.
  Duplicate, unknown, malformed and non-accepted overrides fail validation.
- **Disagreements.** Rejected and nuanced findings stay `disagreement-preserved`.
- **Structure, not resolution.** Verification records structural changes only,
  and never exposes a `resolved` flag; only the next critic pass judges that.

The orchestrator's `requestAdjudicatedRevision` carrier saves the exact report,
plan, overrides and derived trace on the run snapshot, and passes it only to the
matching revision. The author adapter sends that content-safe carrier with
instructions to apply accepted findings, keep rejected or nuanced disagreements,
and keep the grounding safeguards. Legacy revision requests stay separate.
Invalid provider lineage fails closed without a trace, and no raw prompts, responses or hidden reasoning are stored.

### Attribution

A version 2 trace carries `attribution`: every changed block (by positional
`blockKey`) with the accepted findings that targeted it, the accepted findings
no changed block could be tied to, and a `findingIdentity` for every finding
(#1108). Version 1 traces have no attribution and still load and replay.

- **Patch revisions** take attribution from each edit's `findingIds`
  (`source: "edits"`). A replayed execution keeps its stored attribution,
  because the edits are not stored.
- **Full rewrites** derive it from the block diff and each finding's target: a
  claim finding maps to its block, a section finding to every changed block of
  that section.

### Finding identity and classification

Ids are minted per execution and change on every revision, so findings are
matched by `findingIdentity`: `normalizedCode|targetKind|locator`.

- **Code:** lower-cased, with punctuation runs collapsed to `-`.
- **Locator:** a claim's block is `<sectionKind>#<n>/b<i>` (the n-th section of
  that kind, the i-th block), a section is `<sectionKind>#<n>`, requirement,
  evidence and rubric targets keep their stable ids, and the artifact is
  `artifact`.
- **Ignored:** messages and severity, so near-duplicates in one block collapse.
- **Omissions:** an omission-check finding targets the evidence chunk its
  message names, so each left-out accomplishment is its own finding and matches
  itself across rounds (#3471). When the run has a CV selection, the message
  leads with the ledger entry the accomplishment states (`ledger:<id>`), and
  that entry is the target, so omissions from one chunk stay apart (#3581).
  Without a match, two omissions from one chunk share a target; a free-form
  omission message keeps the artifact target.

After the critic reviews the revised artifact, the orchestrator stores a
content-free `findingClassification`:

| Class          | Meaning                                                                    |
| -------------- | -------------------------------------------------------------------------- |
| `persisting`   | An accepted finding whose identity the pass raises again                   |
| `resolved`     | An accepted finding the pass does not raise again                          |
| `new`          | A finding that matches no adjudicated finding                              |
| Not classified | A recurring rejected or nuanced finding, which is a preserved disagreement |

The key is positional and code-based, so a reworded code, or a revision that
inserts or reorders blocks, turns a real match into one `resolved` plus one
`new`.

## When the loop stops

The orchestrator stops at the configured round, cost or time limit, when quality
is stable, when the draft is ready, or when the candidate reviews early. It never
loops to optimize a subjective score. The default author and critic come from
different companies, and both model versions are recorded in run history.

### Stop rules

The rules run after each critic pass, in
`packages/orchestrator/src/consensus-stop.ts` (#1113):

| Reason                | When                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `consensus-ready`     | No blocking finding, the rubric is met, and the previous round's blocking findings are resolved                                                                                 |
| `ready`               | Ready, with nothing resolved this round                                                                                                                                         |
| `stable-convergence`  | Scores stop moving between rounds                                                                                                                                               |
| `persisting-findings` | A blocking finding with the same identity blocked two rounds in a row; the run pauses for the candidate, autopilot included, and records the identities in `persistingFindings` |
| Limits                | The round, cost or time limit, or a stop by the person                                                                                                                          |

Which findings count:

- **After an adjudicated revision,** only accepted blocking findings count, so a
  recurrence the candidate rejected never pauses.
- **Without adjudication,** as in autopilot rounds, the previous round's blocking
  identities (`latestEvaluation.blockingFindingIdentities`) are compared with
  this round's.
- **The candidate's decision sticks.** An identity the candidate rejected,
  overrode or deferred never pauses again; only accepted or undecided findings
  do. `RunStore.listFindingDecisions` lists the decisions, and
  `latestEvaluation.blockingFindingRefs` maps each identity to the review's
  finding id.
- **Near misses never pause.** Inserting a block can turn one finding into a
  resolved-plus-new pair, which does not match.

The finding-based reason is stored on `latestEvaluation.stopReason`, and the
others on the stopping decision's `stopReason`. The run details drawer words
every reason in plain language (`packages/ui/src/stop-reason.ts`).

### The version a review ends on

A review that ends rests on the checked version with the fewest blocking
findings, the later one on a tie (#4007). A later round can lose good lines, so
the last version is not always the best. The rules are in
`packages/orchestrator/src/kept-version.ts`:

- **What compares:** only versions a critique finished on, and only since the
  candidate's last revision request. A revision they asked for is never undone.
- **A wrong fact both versions hold** does not send the review back: the earlier critic
  missed it, and going back would hide it.
- **What the run keeps:** `round`, the artifact and its findings go back to the
  kept version. The later one stays on the snapshot as `passedOver`, with its
  findings, and its round reads `passed-over` in the run record.
- **Rounds stay used:** the round limit counts every round that ran. A revision
  requested afterwards starts from the kept version in a new round, with a
  version number above every earlier one.
- **What the person sees:** a note names both versions and their blocking
  findings, and the comparison opens the one set aside. The draft shows no
  change marks, because they would run from the later version back (#4075).

When the newest version could not be checked, going back to a checked version
follows the same rule.

### Autopilot

With the off-by-default workspace autopilot, the loop keeps revising through
blocking findings and stable scores until the round limit. It pauses earlier
only when the draft is ready, a blocking finding persists, or on a conflict: a
disputed claim or a blocking factuality finding. A conflict gets one revision
first: in round 1 the writer revises to bring the claim back in line with its
evidence, and a conflict from round 2 on pauses the run.

The conflict pause replaces the evaluation's reason in the run event and is
kept on the snapshot as `autopilotPause`, from which the review state marks
approval readiness with `autopilot-conflict`.

### Readiness report

`packages/schemas` owns the strict, versioned `independentReadinessReport`. It
records the context and artifact identity, the independent-review record, input
completeness, all seven rubric dimensions, and the deterministic and critic
findings with their provenance.

The assembler in `packages/evaluations` orders the findings, assigns their
origin, validates the report, and returns an immutable projection with no
provider payloads or hidden reasoning.

The accuracy score starts at 100% and loses 35 points for each wrong claim and
25 for each claim only marked disputed. A claim counts once, whether a
deterministic check, the critic or both report it. Warnings do not count, and
neither do findings the candidate rejected, overrode or deferred; an error
still blocks approval either way. A stored score is never rewritten.

### Stopping decision

`packages/schemas` also owns the application-readiness stopping decision. It
binds one readiness report, an optional latest revision trace, the exact
artifact and context identities, the artifact's version chronology,
per-dimension agreements, content-free deterministic checks, blockers,
limitations, loop context and the derived stop fields.

`evaluateApplicationReadinessStoppingDecision` (`packages/evaluations`) validates
the artifact, report and trace, reruns deterministic validation, and applies
conservative blockers and stop-reason precedence. It stores no messages, source
excerpts, payloads or reasoning.

Human approval stays a required literal in the contract: application-ready
never means approved.

## Approval and review edits

At approval, the application assembles a fresh report for the current artifact,
saves the readiness decision with an exact artifact checksum binding, and
requires that same binding before export. A revision or replaced artifact
clears the binding. Older snapshots without it fail closed at export until a
new approval records it.

The candidate's review edits reach the approved CV (#1876). When any edit
changes a block's text, `approve` takes the latest edit per block and builds one
new artifact version:

- each edited block carries the new text, with one `edit` decision per block;
- claims in an edited block keep their evidence links but become `unverified`,
  and a block's only claim takes the new text;
- final checks run again on that version, so a fixed placeholder clears its
  check and a new unsupported figure blocks approval unless overridden.

Approval binds that exact version, and export renders it. A blocked approval
with edits saves nothing and fails with `edits_readiness_blocked`, naming the
checks.

The critic does not review the edits; the round's critique still counts as the
review of the parent version. The edited version's finding ids are scoped to
that parent, so recorded decisions still show after approval (#1929).

## Rendering and export checks

`packages/rendering` draws an approved artifact as Markdown, DOCX or PDF. It
never truncates, reorders, summarizes or rewrites content to meet a page
target; an overflowing PDF is a QA signal instead.

Headings, the document title and the `lang` of the HTML and DOCX follow the
artifact's language. French is typeset at export: an ordinary space before
`: ; ! ? »` or after `«` becomes a no-break space, so the mark never starts a
line (`packages/rendering/src/language-conventions.ts`). The approved
artifact and its checksum are unchanged. English and French are the supported
languages; German, Spanish, Italian, Dutch and Portuguese are offered as
previews.

```mermaid
flowchart LR
  approved["Approved artifact<br/>(exact version)"] --> template["Template<br/>Modern, Classic, Compact"]
  template --> profile["Layout profile<br/>one or two pages"]
  profile --> md[Markdown]
  profile --> docx[DOCX]
  profile --> pdf["PDF"]
  md & docx & pdf --> qa{"Rendering QA"}
  qa -->|content or layout failure| refuse[Nothing written]
  qa -->|passes, or page fit only| write["File written,<br/>length warning if needed"]
```

### Layout profiles

| Profile                       | Used by         | Look                                                                                                                                                          |
| ----------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `standard-two-page` (default) | Classic, Modern | 9 pt body at 11 pt leading, 10.5 pt bold headings with a rule, a 16 pt title, 12 mm side and 10 mm top and bottom margins; about 2,000 words fit on two pages |
| `compact-one-page`            | Compact         | One-page density, unembedded Helvetica in the PDF                                                                                                             |

The profile is recorded with the source-content and rendered-byte checksums
and applied the same way to HTML, PDF and DOCX.

- **Fonts.** The two-page PDF embeds Carlito, the Calibri-metric-compatible font,
  in full as a Unicode font, so every character it has a glyph for reads back as
  written. The DOCX names Calibri with the same leading. Carlito Regular and
  Bold are vendored unmodified (SIL OFL 1.1) as a generated, compressed
  TypeScript module, so no runtime needs a file lookup; a
  two-page PDF is about 570 kB. Wrapping and length use the font's real advance
  widths. Source, checksums, licence and regeneration steps are in
  `packages/rendering/fonts/carlito/NOTICE.md`.
- **Layout version.** Exports record `cv-controlled-v4` (role context lines, bold
  labels, compact lists). Records written as `v3` (role headers), `v2` or `v1`
  still parse.

### Runs of bullets in Modern

Modern keeps a run of bullets light and readable (`bullets.marker: "dash"`):

- **Marker and indent.** A small accent dash, then one indented column for every
  line of the bullet, with a little space between bullets.
- **Page breaks.** A bullet of up to six lines is never split. A role header stays
  on the page of its context lines and first bullet.
- **Paragraphs.** One that follows a run of bullets gets the space a role header
  gets. In the PDF, no line of body text holds a single word.
- **Role headers.** A dated one is teal with its dates. An undated one is near
  black, with its web links light.
- **Body size.** `fitTemplateToPages` (`template-fit.ts`) picks the largest size up
  to `maxBodyPt` that adds no page. Word and the print view must also leave a few
  lines free, because they wrap the text themselves.

The length estimate and the author's page fit measure at the smallest size.

### How the layout reads structure

The layout reads structure from the blocks without editing their text:

- **Headline.** A header's first block written as `Name | contact details` draws
  the name alone at the name size and the rest as a contact line, when the part
  before the first `|` reads as a name and the rest holds an email, phone or
  profile address (`header-lines.ts`, #1931).
- **Role headers.** In Experience and Projects, a paragraph directly followed by
  bullets, or with a `|` segment and followed by a plain paragraph, is a role
  header (`role-header.ts`). So is a line that ends with its dates and has a
  project's header under it. A header is bold with extra space before it, except under
  a section heading. A trailing month-year or year range is right-aligned on the
  same line, and a line too long to share its row with the dates falls back to
  plain bold.
- **Context lines.** A plain paragraph directly after a role header is a context
  line and stays regular. After a header with a `|` segment, so is every further
  paragraph that ends as a sentence.
- **Labels.** A paragraph or bullet opening with a short `Label:` and a space (at
  most five words and 40 characters, with a letter, not a URL scheme or a time)
  draws the label bold.
- **Compact lists.** Three or more consecutive one-line bullets are drawn as one
  wrapped paragraph joined by `·` (`minCompactListItems` in
  `compact-list.ts`). A run with a two-line bullet stays bullets.

The PDF tags label, compact and title lines with marked content, and the DOCX
uses a `CompactList` style, so the inspectors split compact paragraphs back into
bullets, rejoin labels, and read a wrapped headline as one title (#1929).

Role headers use PDF font resource `F3`, a second name for the bold face of `F2`
on the same embedded file, so the inspectors read them as body text, not
sections. The `|` before a right-aligned date is not drawn; the inspectors
restore it, so content integrity compares role lines like any paragraph.

### Templates

A rendering template is validated data (`renderingTemplateSchema`,
`@draft-loop/schemas/rendering-template`): margins and page target, font sizes
and line height, spacing, heading rule and case, name and body alignment, the
bullet marker, role header colour and context-line style, and an optional
accent colour. Every value is bounded,
and enums accept only what the renderer draws.

| Template  | Profile             | Notes                                                                                                                                                           |
| --------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modern`  | `standard-two-page` | The export default. Left-aligned name, uppercase headings and dated role headers in a teal accent, left-aligned text, light dashes for bullets, 9 to 10 pt body |
| `classic` | `standard-two-page` | The renderer's fallback when no template is named                                                                                                               |
| `compact` | `compact-one-page`  | Chosen by default for a one-page run                                                                                                                            |

`profileFromTemplate` (`templates.ts`) derives the profile all formats share.
Settings a template does not carry (font names, wrapping caps, preview spacing,
title and heading leading) are fixed per page target, except that the title line
grows to fit a larger name. `renderArtifact` takes an optional `templateId` and
still accepts `layoutProfile`; naming both requires that they agree.

Every output draws the template's options (the printed PDF and DOCX since #1412,
the built-in PDF writer since #1791):

- **DOCX:** paragraph styles carry the look: `Title` alignment, `caps` and the
  accent on `Heading1`, and dashes with `keepLines` on `ListBullet`. A template
  that asks for justified text or an italic context line also gets the
  `Labelled` and `RoleContext` styles.
- **Built-in PDF writer:** name alignment, fill colours for the name, contact
  line, headings and role headers, the rule colour, bullet dashes, and on
  request justified lines and a slanted context line. Capitalised headings carry their written text
  as `/ActualText`.

In both, the text stays as written, so QA reads the same words as from Classic.
The template's id and version are on `RenderedDocument.metadata.renderingTemplate`
and in the export payload as `renderingTemplate`; the QA report keeps only the
layout profile.

**Choosing a template.** The person picks it at export (#1330):
`ExportCommand.templateId`, `export --template <id>` in the CLI, or `templateId`
in the API's export request, which accepts only built-in ids. A chosen
template's page target replaces the writing policy's in the length warning.

### Printed PDFs

A host may print PDFs from HTML instead of using the built-in writer (#1362):

1. `renderPrintHtml` (`print-html.ts`) builds one self-contained A4 HTML document
   for the template. It embeds Carlito and marks every visible block with
   `data-dl-unit`, whose text is exactly the block's text. Bullets are a real `•`
   in a hanging indent, uppercase headings are a CSS transform, and keep rules
   are CSS `break-*` properties.
2. The host's `PdfPrinter` prints that HTML and reports the marked units.
3. `exportApprovedRun` builds the export from those bytes (`renderedPrintedPdf`).
   `buildPrintedPdfRenderingQa` compares the reported units with the artifact
   and takes the page count from the PDF.

An export that fails QA writes nothing. No current host passes a printer: the
v0.8 desktop did, and the CLI and the server draw every PDF with the built-in
writer.

### Rendering QA

`buildRenderingQaReport` produces a strict, immutable, content-free report after
approval and before any file is written, and saves it with the export history.
It covers visible-content integrity, section and block order, active-content
signatures and PDF page counts. Markdown uses deterministic QA; PDF and DOCX use
controlled byte inspectors.

| Failure                                                                             | Result                                                                                                          |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Content integrity, active content, clipped text, blank page, orphaned section start | The export stops before any file is written                                                                     |
| Page fit only (PDF)                                                                 | The file is written, the report keeps `passed: false`, and one `Length warning:` line gives the real page count |

DOCX and Markdown write the same length warning from their length estimate.

- **The PDF inspector** checks page targets, blank pages, text coordinates (each
  run measured with the font's real widths against the right margin) and
  orphaned section starts where page boundaries show them.
- **The DOCX inspector** checks OOXML text order, explicit page breaks, package
  integrity and relationship targets. OOXML cannot establish true office
  pagination or clipping, so that limit stays explicit; this is not
  cross-viewer certification.

Structured links and images are not supported by the current artifact model.
