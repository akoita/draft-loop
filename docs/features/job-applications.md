---
status: available
---

# Job applications

A job application holds one target job: its brief, its runs and its
application material. This page is for a candidate starting and finding
applications, and a developer changing job intake or the Home list.

## Where it runs

On every server: self-hosted, hosted and the desktop client over it. A page
address is fetched by `apps/page-fetcher`, the only runtime that reaches public
web servers.

## How to use it

1. On Home, choose **New application** and give the job three ways: paste the
   post, attach a job file, or enter the job page's address.
   On Simple and Guided display the job comes first. The name, folder and
   language wait under **More options**: Redakloop takes the name from the job,
   and writes in the job ad's language when you keep the default.
2. A page address is fetched only after you approve it and choose
   **Extract**. Its text goes to the extraction model, which drafts an
   **opportunity brief**. The model is asked for every responsibility and
   requirement the posting states, never a selection. The application keeps
   a copy of the page's text, dated, so the job stays readable after the
   page expires.
   The review's **Job** tab shows it with the page's address.
   If the page cannot be read, the step says why and offers **Replace the job
   description**. Creating an application again with the same address opens
   the one you already have instead of a second one.
   **Replace the job description** opens the New application form's job
   posting part, filled with the current text and address. Paste or edit
   text, give another address, or attach a file; saving extracts the
   requirements again. **Cancel** keeps the job and its requirements. An
   application with a review keeps its job.
3. Check the brief, edit it, and mark the version reviewed. A run pins one
   reviewed version. **How Redakloop read the job** shows the role's mission,
   seniority, scope and domain, quoted or marked inferred, implied
   expectations as guidance only, and every sentence of the posting by kind,
   folded. Each requirement shows the words behind its priority. While
   editing, change any sentence's kind; saving keeps it in the new version. On the hosted service a run starts only from a reviewed
   brief, so the start checklist keeps the requirements step open until one
   exists.
   On Simple and Guided display, Redakloop does steps 2 and 3 for you: it
   extracts the requirements when the application opens, with no consent
   step since only the job text is sent, and marks the draft reviewed when
   it holds requirements and no open problem. **View requirements** still
   opens the brief. Show everything keeps both steps manual.
   While Redakloop reads the job, the job step shows a page being scanned. On
   Simple and Guided display, **Write my CV** then says "Ready as soon as we've
   read the job", unless your profile is also missing.
   Before a start, **Advanced options** in the review step holds the two
   rarely needed choices: starting from the raw job description while the
   brief is still a draft, and a writing policy override for this job only.
4. Select **Write my CV** (**Start review** on Show everything). When your plan
   does not include the default models, the dialog offers the presets it does
   include. The one you apply is kept for this application only.
5. Home lists every application with search, a status filter, sort and a
   **List** view. A card says **No requirements yet** until the application
   has a brief or a run. Group applications in one-level **folders**; deleting a
   folder keeps its applications.

Each job source is screened for hidden instructions; a flagged source is held
until an owner or admin releases it
([Sensitivity and screening](sensitivity-and-screening.md)).

## How to test it

- Walk step 3 of the [local server stack](../operations/local-server-stack.md)
  with a fictional job post.
- Focused tests: `apps/api/src/job-page-brief-routes.test.ts`,
  `apps/api/src/application-folder-routes.test.ts`,
  `apps/api/src/application-lifecycle-routes.test.ts`,
  `packages/ui/src/job-description-panel.test.tsx`,
  `packages/ui/src/new-application-form.test.tsx`,
  `apps/api/src/application-job-copy-routes.test.ts`,
  `packages/ui/src/opportunity-brief-review.test.tsx` and
  `packages/ui/src/home-list-model.test.ts`.
- After a change to the extraction prompt or model, run the paid
  [brief extraction check](../evaluation/brief-extraction-check.md) with the
  owner's go.

## Surfaces

| Kind   | Surface                                                                        |
| ------ | ------------------------------------------------------------------------------ |
| Screen | Home list and folders, New application form, opportunity brief review, Job tab |
| API    | `/v1/workspaces/{id}/applications`, `.../applications/from-file`, `.../job`    |
| API    | `POST .../applications/{applicationId}/job/copy`                               |
| API    | `PUT .../applications/{applicationId}/job`, `PUT .../job/from-file` (replace)  |
| API    | `/v1/workspaces/{id}/opportunities`, `.../{briefId}/versions`, `.../review`    |
| API    | `/v1/workspaces/{id}/application-folders`                                      |
| MCP    | none yet; planned in [#2440](https://github.com/akoita/draft-loop/issues/2440) |

## Limits

- Only public job pages are fetched, one approved address per application.
- A page that times out is fetched once more after two seconds, since the
  page fetcher may be starting up. A second timeout, or any other refusal,
  asks you to try again or paste the job text.
- A page is read from its schema.org `JobPosting` data first, then from the
  job post a JavaScript board embeds in its page state (Greenhouse boards do),
  then from its visible text. A page that gives fewer than 40 words is refused
  before anything is saved, with **Paste the job text** or a job file as the
  way on.
- On a LinkedIn page in English, only the ad and its criteria are kept, for
  you and for the models: the cookie notice, sign-in forms and other jobs are
  left out. A page laid out differently is kept whole. An older saved copy is
  shown and read the same way.
- A page keeps at most two copies: the first one and the newest one. A later
  read never replaces the first copy, so a closed or expired page cannot erase
  the job.
- An application added from a page before copies were kept has none. Its
  **Job** tab offers **Save a copy now**, which reads the approved page once
  more, and **Paste the description** for a page that is already gone.
- Folders are one level deep; an application sits in at most one folder.
- Drafting is tuned and evaluated on software and tech roles so far. Other
  roles work, and the sign-up screen, the New application form and the user
  guide say so; [#3086](https://github.com/akoita/draft-loop/issues/3086)
  extends tuning and evaluation to more professions.

## Related

- [Hosted service architecture](../architecture/hosted-service.md) for the
  page fetcher and screening
- [Review and export](review-and-export.md), what a run does with the brief
