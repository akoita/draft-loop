# The writing loop

With `DRAFT_LOOP_WRITING_LOOP=on`, one writer writes the CV over several turns
and checks answer with reasons. The setting is off by default: a few single
tries on real jobs have judged its CVs, not a repeated comparison. This page is for contributors who change how
a CV is written. [ADR 0013](../adr/0013-writing-loop.md) records why it exists.

It replaces four boxes of [a run at a glance](drafting-and-review.md#a-run-at-a-glance):
the plan, the draft, its grounding checks and the critique. Stop rules, approval
and export are the same: [the harness](harness.md) compares the two.

A run makes few passes on purpose: three writer turns for a draft, two for a
revision. In two measured runs, long rewriting took most of the time and removed
good lines, without a better CV to show for it.

There is no plan step. The writer reads every passage itself, and a plan made
before a line is written only adds three calls. So a run also makes no accomplishment
selection and no cost forecast before its first draft; each call is still priced
against the run's limit before it is sent.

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
  notes -->|nothing open after<br/>a clean reading| done["Finished draft"]
  done --> stranger["First reading<br/>job and printed pages only"]
  stranger -->|what was remembered,<br/>what was not proven| review["Recruiter's review<br/>all the evidence, at most 8 points"]
  review -->|not yet: the open points| writer
  review -->|send| person["The person decides"]
  review -->|round limit,<br/>or a round changed nothing| person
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
   A source is cut at blank lines, so a job's employer and dates are often a passage
   apart from its text (`passage-headings.ts`). The check and the reader see the
   headings above a cited passage, and a line that states one cites it too.
   With `DRAFT_LOOP_FOUND_CITATIONS=on` (off by default), code also adds the citation
   a line most likely forgot: the closest passage under the same heading that states
   the missing figure, date, address or name, or the only passage that holds a figure
   or an address. The reader is told and decides whether it speaks of the same thing.
4. **Code notes what is wrong with the whole CV** (`draft-notes.ts`): the printed
   page count, a name left in the header's title, which does not print, a missing job or section, a job heading with nothing under it, missing
   contact details, more than four bullets in a row, small print, and the [quality warnings](drafting-and-review.md#deterministic-quality-warnings).
   Small print means the CV fits its pages only under 10 points, or a page break
   cuts a job in two. The note says how many lines to take out to print at 10 points.
   When the last page ends on eight empty lines or more, a note tells the writer,
   so it can add a strong proof from employed work it left out.
5. **The writer gets the refused lines, the reasons and the notes**, then answers
   with new edits.

## What never happens

Code never writes, shortens or repairs a line. The finished CV holds the
writer's words only. A line that is still refused at the end is left out and
reported with its reasons (`line-left-out`).

## When a round ends

| End                                                                    | What the round returns                                    |
| ---------------------------------------------------------------------- | --------------------------------------------------------- |
| The writer sends no edit                                               | The CV as it stands                                       |
| Nothing is open after the writer has read a clean CV once              | The CV with its last changes                              |
| Three turns for a draft, two for a revision                            | The CV as it stands, refused lines reported               |
| A later turn fails, or three quarters of the remaining budget is spent | The CV written so far                                     |
| The first turn fails, or no line stands                                | A failed step with its bill, retried like any author step |

When the reader does not answer for a line, the line stands and the next turn
asks again. If it is never read, the review says so (`line-not-compared`).

## The recruiter's review

Two calls to the critic's model read each finished draft:

| Call                               | Sees                                                        | Answers                                                                                       |
| ---------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| First reading (`first-reading.ts`) | The job and the printed pages                               | What it remembers, what it was not convinced of, what was hard to read, whether it would call |
| Review (`recruiter-review.ts`)     | The same, the lines, all the evidence and the first reading | The job's needs, then the points                                                              |

The first reading has no evidence, so it cannot credit the CV with a fact the
pages do not say. If it fails, the review goes on without it.

The review also gets the text size, the jobs a page break cuts and the lines too
many, so it can ask for a shorter CV.

The review first names three to five needs the job turns on, and the best proof of
each in the evidence. This makes it compare the CV with what the candidate could
have shown. It then gives at most eight points, the most decisive first:

| Point           | What it says                                                       |
| --------------- | ------------------------------------------------------------------ |
| `missing-proof` | The evidence proves something the job turns on and the CV hides it |
| `weak-line`     | A line takes room and proves little for this job                   |
| `unclear-line`  | A line proves something and a reader misses it                     |
| `opening`       | The headline or summary does not make the case                     |
| `wrong-fact`    | A line contradicts its evidence, or claims the whole for a part    |
| `form`          | Something in the pages makes a reader stumble                      |

- **A point that adds text** names the line that can make room for it, only when
  the last page has no room to spare.
- **A quote** is shown only when a passage holds those words. A contradicted
  fact without one is a doubt and does not block. The quoted passage has to be
  about the same thing as the line.
- **A point that would add a weakness**, such as a failure or a limit, is
  dropped. Only a contradicted fact may lower a claim. A measured comparison is no
  weakness when the line gives the decision it led to and the job names the
  subject: the writer and the reviewer both keep it, cost or tie included.
- **A blocking point** could change whether the candidate is called. On
  Autopilot it starts the revision. The other points stay as advice.
- **The verdict** is `send` or `not-yet`. Code derives it from what still blocks,
  so the two never disagree. A quoted contradicted fact blocks even when the
  reviewer would send.
- **A requirement the revision gave up** is announced, not blocking.
- **The candidate's own notes** in the evidence on how a fact is told, such as an
  exact name or what never to claim, bind the writer and the reviewer. Nothing else
  in a passage is an instruction.
- **A passage that corrects another one** holds over it, then the more recent one. The
  writer and the reviewer see every passage, so both apply it. The fact reader sees
  only the passages a line cites.
- **A routine operation is weak proof.** Work that a title or a certification in the CV
  already leads the reader to expect stays out, unless the job is about that work.
- **Small things a reader checks** are asked of both models: a contact line that
  fits where the job is done, every certification and badge of the evidence, and
  plain words in place of a literal translation. A technology shown only in a small
  piece of work is named at its real size. A job done from an office where the
  candidate already lives gets no offer of remote work.
- **Coverage verdicts** come in the same answer, in the usual format.

The review is the only critic call that weighs the whole career against the job, so
it runs at high effort at least, with room for 48,000 output tokens. The fact
reader and the first reading keep the effort of the critic's profile.

The reviewer reads text, not an image, so it cannot judge fonts or colours.

## How the two agree

The writer and the reviewer work on the CV until both would send it, as two people
would. Each review after the first gets its own earlier points, with the line each
was about, the writer's answer to it, and the lines changed or removed since.

1. **The writer answers each point:** what it changed, or why the CV is better
   without that change.
2. **The reviewer settles its earlier points first.** It lets one go when the CV
   answers it or the reason is good, and repeats it only when it could still cost
   the candidate the call.
3. **A new point blocks only when the changes caused it:** it is about a new or
   reworded line, or a removed line held a best proof. A contradicted fact always
   blocks. Anything else new is advice, because a fresh look always finds one more
   thing to show.
4. **A point the person turned down is closed**, except a contradicted fact.
5. **Advice is answered once.** When the first review would already send the CV and
   still gives advice, Autopilot has the writer answer it in one more round. If that
   round leaves the CV with a blocking point, the version the reviewer would send is
   kept.

| The rounds end when                                       | Stop reason                                  | What the person gets                         |
| --------------------------------------------------------- | -------------------------------------------- | -------------------------------------------- |
| The reviewer would send the CV and nothing blocks it      | `consensus-ready`                            | The CV, with the remaining advice            |
| Only requirements the evidence does not cover are left    | `blocked-findings`                           | The CV, and the gaps to accept               |
| A round changed no word and the reviewer still would wait | `persisting-findings` or `blocked-findings`  | The CV, and the points the two disagree on   |
| The run's round limit is reached                          | The same                                     | The version with the fewest blocking points  |

The share of the job's requirements the CV covers no longer holds back a CV the
reviewer would send: a posting lists more than one person has done, and the reviewer
weighed the whole job. A gap it reports on a critical requirement still blocks, and so
does every other check.

A conflict or a point that comes back does not pause the run on Autopilot, since
the two may still settle it. These rules apply to any critic that gives a verdict;
one that gives none keeps the [stop rules of the default process](drafting-and-review.md).

**Give a run room to agree.** The round limit stays the run's own, 2 by default on
the server, so set 5, for example with `--max-rounds 5`. The server's default is not
raised here because the credits of a run follow its round limit.

## A revision

A revision starts from the draft under review. The writer sees its lines under
short ids, the critic's findings by line, and the person's direction. When the
person decided on the findings, only the accepted ones are sent. Coverage warnings from
word matching never are. A line that
cites text the run did not retrieve, such as the person's own edit, keeps its
source.

When a revision takes lines out, a note lists them. The writer
puts back any line that proves more for the job than one that stayed.

## A CV the person's assistant writes

A prototype, off unless `DRAFT_LOOP_ASSISTANT_CV=on`. The person's own assistant takes the
writer's place through two agent tools, under the `cv:write` scope. No form offers that
scope yet.

```mermaid
flowchart LR
  material["get_cv_material:<br/>job, rules, passages"] --> assistant["Assistant writes<br/>the whole CV"]
  assistant --> check["submit_cv:<br/>code checks every line"]
  check -->|reasons| assistant
  check -->|save, when the person asks| run["Run: one fact reading,<br/>one review, no rewrite"]
  run --> person["Person reviews,<br/>approves, exports"]
```

- **The material is what a run would send its writer.** Withheld sections and facts kept
  out of a CV stay out. A long career comes in pages of 100,000 characters.
- **It leaves Redakloop.** The passages go to the assistant's own account and its
  provider's terms, so the assistant must ask the person first.
- **The check calls no model and saves nothing.** A material id ties the CV to the exact
  job, rules and passages. When one of them changes, the CV is refused.
- **Saving starts a normal run**, with its price, consent and spend cap. The run keeps the
  CV as its first draft and names its writer `candidate-assistant`.

## Cost

Every writer call sends the same prefix: the brief, the run's context and the
passages. The first turn writes the provider's prompt cache and each later turn
reads it. Only the current lines, reasons
and notes are new input. The bill of every turn and reading is recorded on the
author step.

Each round adds a revision and two calls to the reviewer's model. Every review sends
the same prefix, so a later one can read the passages from the provider's cache. Most
runs should end before the limit; the run's cost limit holds whatever the round.

### Reuse between a person's runs

`DRAFT_LOOP_SHARED_EVIDENCE=on` changes how the writer and the reviewer receive the
passages, not which ones. It is off by default: no paid comparison has judged the
CVs it gives.

| Part of the prompt | Off                                                            | On                                                                 |
| ------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| Order              | The job, the passages, the suggestions                         | The passages, the job, the suggestions                             |
| Each passage       | A record with its id, source, line numbers and text            | Its text under its id, grouped by source                           |
| Cache breakpoints  | One, after the suggestions                                     | One after the passages, one after the suggestions                  |
| OpenAI cache key   | The run's context snapshot                                     | A hash of the instructions and the passages                        |

```mermaid
flowchart LR
  subgraph shared["Same for the person's next job"]
    brief[Brief] --> passages[All passages]
  end
  subgraph run["Same for every turn of the run"]
    job[Job and rules] --> plan[Suggestions]
  end
  passages --> job
  plan --> turn[This turn's lines and notes]
```

A second run on unchanged evidence reads the passages from the cache only while the
cache lives: five minutes for a Claude writer, the provider's lifetime for the reviewer.
Any change to the evidence or to the brief writes them again. So does a run that
retrieves passages for its job instead of sending every one. Nothing about the job may
move before the passages: a test runs two jobs through the pipeline and compares what
they send.

## Where the code is

Everything is in `packages/application/src/writing-loop/`:

| File                        | What it holds                                                   |
| --------------------------- | --------------------------------------------------------------- |
| `writer-brief.ts`           | The writer's brief and its turn instructions                    |
| `evidence-input.ts`         | The passages and the job, as both models receive them           |
| `line-format.ts`            | The edits a writer sends and the CV under way                   |
| `line-check.ts`             | The checks code settles, and the questions it passes on         |
| `passage-headings.ts`       | The headings each passage stands under in its source            |
| `line-reader.ts`            | The fact reader's prompt, input and answer                      |
| `draft-notes.ts`            | The notes on the whole CV                                       |
| `writing-loop.ts`           | The turns and the stop rules, with no provider code             |
| `draft-artifact.ts`         | Between the CV under way and the run's artifact                 |
| `writing-loop-agent.ts`     | The author agent that calls the models                          |
| `first-reading.ts`          | What a stranger keeps from the printed pages                    |
| `recruiter-review.ts`       | The reviewer's prompt, points and findings                      |
| `recruiter-review-agent.ts` | The critic agent that calls the reviewer                        |
| `printed-pages.ts`          | The text of each page as it prints                              |

A CV the person's assistant writes is in `packages/application/src/assistant-cv/`.

What the rounds do with a verdict is in `packages/orchestrator/src/review-agreement.ts`,
for any critic that gives one.

To check a change without a paid run, use the `writing-loop` settings of the
[offline CV bench](../evaluation/cv-bench.md).
