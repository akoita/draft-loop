# The writing loop

With `DRAFT_LOOP_WRITING_LOOP=on`, one writer writes the CV over several turns
and checks answer with reasons. The setting is off by default: a few single
tries on real jobs have judged its CVs, not a repeated comparison. This page is for contributors who change how
a CV is written. [ADR 0013](../adr/0013-writing-loop.md) records why it exists.

It replaces three boxes of [a run at a glance](drafting-and-review.md#a-run-at-a-glance):
the draft, its grounding checks and the critique. Planning, stop rules, approval
and export are the same.

## One round

```mermaid
flowchart TD
  brief["Brief, job, person's rules,<br/>all retrieved passages"] --> writer
  writer["Writer<br/>sends line edits"] -->|sends nothing| done
  writer --> code{"Line check (code)<br/>figures, dates, addresses"}
  code -->|not in the evidence| refused["Refused line<br/>with its reason"]
  code -->|accepted, with questions<br/>on names and counts| reader{"Fact reader<br/>the critic's model"}
  reader -->|meaning differs| refused
  reader -->|stands| cv["The CV so far"]
  cv --> notes["Notes on the whole CV<br/>pages, missing jobs, contact, bullets"]
  refused --> writer
  notes --> writer
  writer -->|would sign a first draft| early["Early review<br/>same reviewer, once"]
  early -->|at most 5 points| writer
  early -->|no point| done
  notes -->|nothing open after<br/>a clean reading| done["Finished draft"]
  done --> review["Recruiter's review<br/>printed pages, at most 5 points"]
  review -->|a revision| writer
```

1. **The writer sends edits, not a CV.** Each line has an id, a section, its
   text and the passages it states. The first turn writes the whole CV.
2. **Code checks each line** (`line-check.ts`). A figure, a date or an address
   that is nowhere in the evidence refuses the line. A name or a counted word it
   cannot place becomes a question, since it may only be a translation.
3. **The fact reader compares meaning** (`line-reader.ts`), in one call per turn.
   It uses the critic's model, so another company than the writer's judges. It
   looks for a bigger role, a more advanced status, an invented result and a fact
   put under the wrong job.
4. **Code notes what is wrong with the whole CV** (`draft-notes.ts`): the printed
   page count, a missing job or section, missing contact details, more than four
   bullets in a row, and the [quality warnings](drafting-and-review.md#deterministic-quality-warnings).
5. **The writer gets the refused lines, the reasons and the notes**, then answers
   with new edits.

The writer also gets the run's plan, as advice on what to lead with. The plan's
cuts are left out: they name whole jobs before a line is written, so they could
cut the best proof one of them holds.

## What never happens

Code never writes, shortens or repairs a line. The finished CV holds the
writer's words only. A line that is still refused at the end is left out and
reported with its reasons (`line-left-out`).

## When a round ends

| End                                                                    | What the round returns                                    |
| ---------------------------------------------------------------------- | --------------------------------------------------------- |
| The writer sends no edit                                               | The CV as it stands                                       |
| Nothing is open after the writer has read a clean CV once              | The CV with its last changes                              |
| Eight turns                                                            | The CV as it stands, refused lines reported               |
| A later turn fails, or three quarters of the remaining budget is spent | The CV written so far                                     |
| The first turn fails, or no line stands                                | A failed step with its bill, retried like any author step |

When the reader does not answer for a line, the line stands and the next turn
asks again. If it is never read, the review says so (`line-not-compared`).

## The recruiter's review

The same reviewer reads a first draft twice. The first time is inside the
writer's step, once, when the writer would sign it: its points come back as notes
while turns are left to answer them. So what a review finds late still has a
rewrite, and the number of rounds does not change. If that early review fails or
no turn is left, the draft goes on without it. A revision has none, since it
already answers a review.

One call to the critic's model reads each finished draft. It sees the text of
the pages as they print, the lines, the job and all the evidence.

It gives at most five points, the most decisive first:

| Point           | What it says                                                       |
| --------------- | ------------------------------------------------------------------ |
| `missing-proof` | The evidence proves something the job turns on and the CV hides it |
| `weak-line`     | A line takes room and proves little for this job                   |
| `opening`       | The headline or summary does not make the case                     |
| `wrong-fact`    | A line contradicts its evidence                                    |
| `form`          | Something in the pages makes a reader stumble                      |

- **A point that adds text** names the line that can make room for it.
- **A quote** is shown only when a passage holds those words. A contradicted
  fact without one is a doubt and does not block. The quoted passage has to be
  about the same thing as the line.
- **A point that would add a weakness**, such as a failure or a limit, is
  dropped. Only a contradicted fact may lower a claim.
- **A blocking point** could change whether the candidate is called. On
  Autopilot it starts the revision.
- **Coverage verdicts** come in the same answer, in the usual format.

The reviewer reads text, not an image, so it cannot judge fonts or colours.

## A revision

A revision starts from the draft under review. The writer sees its lines under
short ids, the critic's findings by line, and the person's direction. When the
person decided on the findings, only the accepted ones are sent. Coverage warnings from
word matching never are. A line that
cites text the run did not retrieve, such as the person's own edit, keeps its
source.

The first time a revision takes lines out, a note lists them once. The writer
puts back any line that proves more for the job than one that stayed.

## Cost

Every writer call sends the same prefix: the brief, the run's context and the
passages. The plan step sends that prefix too, so its first call writes the
provider's prompt cache and each turn reads it. Only the current lines, reasons
and notes are new input. The bill of every turn and reading is recorded on the
author step.

The early review adds one call to the reviewer's model and at least one writer
turn to each run. The run's own review sends the same prefix, so it can read the
reviewer's passages from the provider's cache.

## Where the code is

Everything is in `packages/application/src/writing-loop/`:

| File                        | What it holds                                                   |
| --------------------------- | --------------------------------------------------------------- |
| `writer-brief.ts`           | The writer's brief, its turn instructions and the cached prefix |
| `line-format.ts`            | The edits a writer sends and the CV under way                   |
| `line-check.ts`             | The checks code settles, and the questions it passes on         |
| `line-reader.ts`            | The fact reader's prompt, input and answer                      |
| `draft-notes.ts`            | The notes on the whole CV                                       |
| `writing-loop.ts`           | The turns and the stop rules, with no provider code             |
| `draft-artifact.ts`         | Between the CV under way and the run's artifact                 |
| `writing-loop-agent.ts`     | The author agent that calls the models                          |
| `recruiter-review.ts`       | The reviewer's prompt, points and findings                      |
| `recruiter-review-agent.ts` | The critic agent that calls the reviewer                        |
| `printed-pages.ts`          | The text of each page as it prints                              |

To check a change without a paid run, use the `writing-loop` settings of the
[offline CV bench](../evaluation/cv-bench.md).
