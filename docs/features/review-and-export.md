---
status: available
---

# Review and export

After a run drafts a CV, you decide the critic's findings, edit blocks, approve
the draft and export it. The same page holds the settings that shape later
runs: the model pair, the run budget, autopilot and writing preferences. This
page is for a candidate reviewing a draft and a developer changing review.

## Where it runs

On every server: self-hosted, hosted and the desktop client over it. The
source-only CLI has its own review and export commands
([CLI and desktop reference](../reference/cli-and-desktop.md)).

An agent or assistant you connected with the **Read reviews** scope reads a
run's review with `get_review`: the draft waiting for approval, its findings
and what blocks approval, so it can explain them in the chat
([agent channel](../reference/agent-channel.md#job-applications-and-runs)).
With the same scope, `get_findings_report` gives every round's findings,
decisions and coverage for analysis, as the Findings tab's **Download report**
does. It counts the job's requirements, which the relevance score follows, and
its responsibilities apart, like the Coverage tab. With **Decide findings**, the agent also records the decisions and edits you ask for,
each logged as the agent's and changeable until you approve, and asks for
another round or pauses, resumes or stops the run. Approving stays
with you here.

## How to use it

1. Open the run. The header's stage track names who works each step, round
   by round: the author drafts (round 1) or revises (later rounds), the
   critic critiques, and you approve. On a narrow screen it folds to one
   line; tap it for the rounds.
2. Decide each finding, or edit a block directly. The recorded decision shows
   as **✓ Accepted**, with what happens next. An accepted blocking finding stays
   and blocks approval until a revision fixes it; once nothing else blocks,
   **Request revision** is beside it. A finding the last revision left unfixed
   says so and asks for a new decision. When a finding shows
   that your career profile itself is wrong, select **Not accurate? See the
   accomplishments behind this**: the closest accomplishments of your
   [career profile](career-profile.md) open under the finding, ready to
   correct without leaving the review. The same link appears under a line
   of the draft once you open it. A correction is saved to the profile; it
   changes the next review, not the draft on screen. To fix the draft too,
   select **Use this wording in the CV line** on an entry: the line takes
   the entry's text as your own edit, which you can adjust. Then decide the
   finding. When the finding says the draft leaves an accomplishment out,
   select **See the accomplishments this finding names**, then **Add this
   to the CV**: the entry becomes the last line of the role shown under
   **Put it under**, marked **added by you**, which you can edit or remove
   in the draft. Change the role there when the suggestion is wrong; the
   panel says when the draft already has a close line. It carries the entry's source quotes as evidence, the
   critic does not read it, and the final CV checks do at approval.
   **Next finding with accomplishments** opens the next one that has
   entries behind it.
3. Approve the draft, or ask for another round; a worker drafts it. You can
   pause, resume or stop a run. When the draft is not ready and you rejected
   or overrode a blocking finding about left-out content, approving first
   lists each such finding with your decision and reason. Select **Approve
   as it is** to go ahead, or **Back to review**. If you changed the draft
   yourself, the button reads **Approve with my edits**, and the override field
   offers a ready-made reason. When those
   findings are the only blocking ones and the only failing final checks
   repeat them, that step is the whole approval: your decisions are recorded
   as the override, and no second reason is asked.
   A decision is recorded but does not change the draft. When the final
   checks still fail, one line says how many blocking findings you decided
   and what can change the outcome: a revision while rounds remain, a new
   review at the round limit, or **Approve with override** with your reason.
   A draft approved with override exports as approved, even when it lacks a
   section the workspace requires.
   On Simple and Guided display the button reads **Approve and download
   PDF**: approving also exports the `modern` PDF once. Above it, a
   **Taken out** list names the claims Redakloop dropped because no document
   showed them, read from the run's findings report.
   On Simple and Guided display, one **What now** box replaces the
   validation banner once the review is done. It names the one next step:
   points to check, **Approve with a reason** for a failing final check, or
   **Your CV is ready to send**. **Look at it** opens the first blocking point
   and moves to it. A requirement gap the critic confirmed never
   blocks there: the box lists it as one to prepare for, the findings queue
   leaves it out, and approving records it as a known gap in the run history.
   A review that ended before approval says why and offers one main action,
   each choice marked Free or Paid (the price shows before anything is charged). A review stopped,
   failed for good or waiting on a version no critique finished offers
   **Bring back version N**, its last checked version, for free. One that used
   its budget offers **Open it for approval**, even while model calls are
   paused. Without a checked version, **Start a new review** is the main
   action. A run whose limit cannot pay for a first draft stops before it
   spends anything, says that it cannot continue and sends no approval
   email. **Leave it as it is** is always there, and is saved on the run, so
   the choice holds on every device until **Show the choices again**. A revision starts only
   when the run's budget and time limit still cover a round like its earlier ones, so the
   critic can check what the author writes; otherwise the review waits for
   approval on its best checked version. When a later round leaves more
   blocking findings than an earlier one, the review ends on the earlier
   version. A note says which version was kept and why, and **Compare with vN**
   opens the one set aside. A revision you ask for is never undone this way. A revised CV is measured in the
   layout it exports with by default: past its page target it is shortened
   before the critic reads it, and a **page target** warning says so when it
   still runs over. Shortening never leaves a role without a line under it, keeps the only
   line that covers an important requirement, and cuts no more than the page
   needs. A run stopped, failed for good or
   waiting on a version no critique finished can go back to its last checked
   version for free and be approved (route `return-to-checked`, agent tool
   `return_to_checked_version`). A run waiting for approval whose rounds, cost
   or time limit allows no revision disables **Request revision**, under **Ask for
   another version**, and says why. On the hosted service a paid review offers
   [one more round](plans-and-credits.md#how-to-use-it) there instead, at the
   price on the button. Without that offer,
   its points box offers keeping each point to approve, or a new review.
   Any run waiting for approval also offers **Start a new review** in
   **Run details**; the waiting run keeps its draft and findings and can
   still be approved.
   Once a draft is
   approved, **Start a new review** also sits on the application, naming the
   writer and reviewer models the new review will use. Changing models in the
   start confirmation of an application sets that application's own pair; the
   account's default pair, which every other application uses, stays as it is.
4. Export the approved draft as Markdown, DOCX or PDF, from the `classic`,
   `compact` or `modern` template (`modern` is the default). `modern` draws
   bullets as light dashes and uses type up to 10 pt when that adds no page. On the hosted
   service these controls are the **Download your CV** card. It leads the side
   panel, and comes before the draft on a phone or a narrow window. **Preview**
   (Alt+P) shows the exact file first, page by page, with the page count
   against the template's target; nothing is saved until you export. A
   Word preview shows the same template's PDF pages, since a browser has no
   Word viewer.
   A web or email address written in the CV is clickable in both files; the
   text is unchanged. An export stops if a Word file would link to an address
   the CV does not show.
   A `modern` PDF keeps each job whole on one page when that adds no page and
   leaves no large gap, and gives up to half a point of text size for it.
   The document title a file viewer shows is the candidate's name followed by "CV".
   Every DOCX and PDF says in its metadata that it was generated with AI:
   keyword `AI-generated`, plus a one-line statement in the DOCX description
   and the PDF subject. The page content is unchanged.
5. Accept or dismiss the **writing preferences** that Redakloop suggests from
   your review choices. An accepted one joins the writing policy, which keeps
   every version. The policy's History tab shows how many runs suggested it.

| Setting    | What it does                                                                                                                                                                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model pair | Author and critic model versions from two different companies, per workspace or per application                                                                                                                                                                         |
| Run budget | Round, cost and duration limits for new runs, under the deployment's ceiling; an estimate shows before a run starts                                                                                                                                                     |
| Autopilot  | On: keeps revising through blocking findings up to the round limit, pausing early only when needed. Off: pauses after a round with a blocking finding. Either way, a round with only warnings revises on its own until the draft is ready or the round limit is reached |

When the chosen writer scored below the recall bar in a recorded evaluation,
the estimate and Run details say so in one note: what was evaluated, when, the
result, and whether this run's critic or rounds differ. It is a recorded
result from the [parity page](../evaluation/manual-parity.md), not a
prediction, and it blocks nothing.

### When a model call fails

The failure card says what the run needs from you. Stop always ends the run,
even while a call is running.

| Card                | Meaning                                                                                     | What to do                    |
| ------------------- | ------------------------------------------------------------------------------------------- | ----------------------------- |
| Retrying on its own | The server retries the step, up to 3 attempts; the card names the next attempt and its time | Wait; Stop asks to confirm    |
| Waiting for you     | A retry or another action needs you, as after a key problem                                 | Fix the cause, then Retry     |
| Can't recover       | No attempt is left                                                                          | Stop, then start a new review |

When the account that pays a model provider has no credit left, who runs the
server decides what the card says:

- **Hosted service:** the problem is on Redakloop's side and nothing needs
  fixing on yours. The card says whether the review's credits were returned (no
  draft was written) or stay used (one was). Try again later.
- **Your own server:** add credit to that provider account, then start a new
  review.

### See what a run did

Open **Run details**, then **Steps**. Each line is one model call: author,
critic or revision, with its round, model, duration and estimated cost. A
failed call names its error type, and a retry shows its attempt number. The
section appears once the run is not executing, and only for a run the server
executed since traces were recorded. It never shows draft or career material.

## Copy a draft version

In the draft column's header, a small pill of icons copies or downloads the
version on screen as Markdown, at any time before approval. Its **⋯** menu
offers plain text instead. With **Compare** open, the previous version has the
same pill (#3425).

- The copy starts with "Draft vN, not approved", the run and the time, so it is
  never mistaken for the final CV.
- Unsaved edits are left out unless you tick **Include my unsaved edits** in
  the **⋯** menu.
- No template is applied: to get the CV as a file, approve it and use Export.
- For every version at once, use **Download report**, then
  **Everything for analysis** on the Findings tab: a zip with each version,
  what changed between them and the findings report.

## Share a review read-only

On a server with sign-in, the **Share** icon beside Copy and Download opens a
window that shares the version under review with other Redakloop accounts.
Nothing is emailed: you send the link yourself.

1. Choose who can open it: **Selected accounts**, one email at a time, or
   **All Redakloop accounts**, which lets in anyone signed in who has the link.
2. Choose what readers see. The CV and the findings are always there. Contact
   details, quotes from your documents and your decisions are off until you
   switch them on.
3. Select **Preview as a reader** to read the exact copy, then **Create link**.

| Afterwards                           | What happens                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| You edit the draft or ask a revision | Readers keep the shared version until you select **Share version N**                       |
| You add or remove a person           | It applies at once                                                                         |
| You select **Stop sharing**          | The copy is deleted and the link stops working at once                                     |
| The end date passes                  | The link stops working; a share lasts 30 days, or 7 or 90                                  |
| Someone else opens the link          | They read **This review is not available**, the same text as for a stopped or unknown link |

The link opens in the browser. To read it in the desktop client, copy the link and
choose **Server > Open the shared link you copied**.

Readers see the CV and the findings side by side, or one at a time on a phone,
with no control that changes anything. Owner-token mode has no other accounts,
so it shows no Share icon. How the copy is kept apart from your data:
[Sharing a review read-only](../architecture/hosted-service.md#sharing-a-review-read-only).

## How to test it

- Walk steps 4 and 5 of the [local server stack](../operations/local-server-stack.md);
  demo mode drafts with no provider call.
- Focused tests: `apps/api/src/review-routes.test.ts`,
  `apps/api/src/export-routes.test.ts`,
  `apps/api/src/export-preview-routes.test.ts`,
  `apps/api/src/preference-suggestion-routes.test.ts`,
  `packages/ui/src/export-template.test.ts`,
  `packages/ui/src/export-preview.test.tsx`,
  `packages/ui/src/provider-recovery.test.tsx`,
  `packages/ui/src/run-steps.test.tsx` and
  `packages/ui/src/run-steps.test.tsx`,
  `apps/api/src/review-share-routes.test.ts`,
  `apps/web/src/review-share.test.tsx`,
  `apps/web/src/shared-review.test.tsx` and
  `packages/orchestrator/src/person-hold.test.ts`.

## Surfaces

| Kind   | Surface                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Screen | Review page, Export area and its preview, run details and its Steps, Home's writing policy                                                  |
| API    | `/v1/workspaces/{id}/runs/{runId}/review`, `.../findings/{findingId}/decision`, `.../findings/decisions` (many at once, one review rebuild) |
| API    | `.../runs/{runId}/edits/{blockId}`, `.../approve`, `.../revision`, `.../pause`, `.../resume`, `.../stop`                                    |
| API    | `.../runs/{runId}/additions/{additionId}` (a line added from one accomplishment; people only)                                               |
| API    | `.../runs/{runId}/exports`, `.../exports/{exportId}/content`, `.../export-preview` (saves nothing)                                          |
| API    | `/v1/workspaces/{id}/writing-policy`, `/v1/workspaces/{id}/preference-suggestions`                                                          |
| API    | `/v1/workspaces/{id}/models`, `.../budget`, `.../autopilot`, `.../runs/estimate`                                                            |
| API    | `GET .../runs/{runId}/trace` (the steps a run executed; content-free, people only)                                                          |
| API    | `GET .../runs/{runId}/record` (the plan, each round's findings and the prompt versions; people only)                                        |
| API    | `.../runs/{runId}/share`, `.../share/preview`, `POST /v1/shared-reviews/open` (people signed in only)                                       |
| MCP    | none yet; run status is planned in [#2440](https://github.com/akoita/draft-loop/issues/2440)                                                |

## Limits

- CV quality is not validated yet (#1309); the drafting row in the catalog
  stays `partial` until that gate passes.
- Claude Haiku 5.5 and GPT-6 Luna are for testing only: they are in no preset of
  the live service, and picking one as a custom pair shows a warning there and
  before Start.
- The server refuses a model pair whose author and critic come from the same
  company.

## Related

- [Drafting and review architecture](../architecture/drafting-and-review.md)
- [Runtime and trust architecture](../architecture/runtime-and-trust.md)
