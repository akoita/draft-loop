---
status: partial
---

# Certifications from your files

Redakloop reads digital badges, certificates in PDF or a LinkedIn certifications
list, one by one or a whole folder, and adds each certification to the career
profile with its dates and source. This page is for
an operator switching the feature on and for a developer changing it.

**Status.** Importing, taking out and the expiry mark work on the Career
evidence page, in English and French. A CV mentions expired
ones with their dates. The feature is off unless the API sets
`DRAFT_LOOP_CERTIFICATIONS=on`, or shows it to some organisations first
([feature previews](../engineering/feature-preview.md)).

## How it works

```mermaid
flowchart TD
  folder["Folder or files"] --> file["Badge file or<br/>LinkedIn list"]
  folder --> pdf["Certificate in PDF<br/>or picture"]
  folder -->|slides, notes| out["Counted and left out"]
  pdf --> check["The person checks<br/>the details"]
  hand["Typed by hand"] --> known
  check --> known
  file --> read["Read by code"]
  read -->|cannot be read| why["Says why"]
  read --> known{"Named in<br/>the profile?"}
  known -->|no| fact["New fact with<br/>issuer and dates"]
  known -->|yes, alone| dates["Only its<br/>missing dates"]
  known -->|yes, with others<br/>or another year| nothing["Nothing changed"]
  fact --> profile["New profile version<br/>with one source"]
  dates --> profile
  profile -->|take out| removed["Only what the<br/>import added leaves"]
```

### Which files are read

| File | What is read |
| --- | --- |
| Open Badges 1, 2 or 3, as JSON or a signed token | Name, issuer, dates, address |
| A PNG badge that holds one of them | The same |
| `Certifications.csv` of a LinkedIn data export | The same, and the licence number |

- **No request is made.** An address in a file is kept, never opened. Badge
  platforms forbid automatic reading of their pages, so the person brings the
  file.
- **An address leads to a page.** Credly's older addresses and the one in its
  badge files become the badge's public page. Another address under `/api/` is
  dropped, because it answers a program with raw data.
- **A course stays a course:** a Linux Foundation course code or a Google Cloud
  Skills Boost badge is not shown as a certification.
- **Nothing is verified.** The saved source says that the issuer was not asked.
- **Other files are refused with a reason:** a ZIP has to be opened first, and a
  picture holds no badge.

### Certificates in PDF, and typed ones

A PDF names nothing, so code only guesses its name, issuer, dates and link. The
`pdf` route answers that guess and saves nothing. The person checks it, and the
`entries` route adds it. That route also takes a certification typed by hand.

| The file | Answer |
| --- | --- |
| Certificate wording, at most 1,600 characters and 2 pages | `yes`, with what it seems to say |
| Next to no text, because the page is a picture | `yes`, with at most the file's title and the day it was made |
| Encrypted or damaged | `unclear` |
| Slides, guides, terms, long score reports, a failed exam | `no` |

- **The day the file was made** is given apart: some platforms make the file
  again at each download, so it may not be the day of the certificate.
- **An unclear date is left out:** `04/05/2025`, or two dates without an expiry.
- **The source says** that the candidate entered or checked these entries.

### A whole folder

The screen reads up to 300 files of a chosen folder and its subfolders, one
after the other. Badges and LinkedIn lists are imported at once. Certificates in
PDF and pictures go to one list, where the person corrects them and adds the
ticked ones together.

- **Missing details come from the path.** With one folder for each issuer,
  `Example Campus/Knots/certificate-1784763543.pdf` gives "Knots" from "Example
  Campus". Paths are read in the browser and never sent.
- **Ids and the person's name are dropped** from a file's name. A name shared by
  files of several folders counts as the person's, also with one letter wrong.
- **A missing issuer is asked for** on its line, since many certificates name it
  only in a logo.
- **Copies share one line,** the most complete one.
- **Some start unticked:** a picture, an unreadable PDF, a likely copy, and a
  name the list already holds.
- **The list waits in the browser.** It keeps its corrections across a reload or
  another page, for 30 days, until the person adds it, cancels or signs out. It
  holds the details shown, never the files.
- **Reading more files** adds to a list that waits; a file read again keeps its
  corrections.
- **Other files are counted,** not reported one by one. A file the browser cannot
  open, such as one kept only in the cloud, is named.

### How certifications enter the profile

- **A new one** becomes one fact, such as "Data Engineer, Example Cloud (issued
  July 2025, valid until July 2027)".
- **One the profile names by itself** gains only the dates it lacks.
- **One named in a line with others** is left as it is.
- **Another year in the profile** is shown, and nothing changes.
- **A renewal** replaces the dates of the earlier import.
- **One the person took out** stays out when its file is imported again. Adding
  it by hand puts it back.

A name matches when the same words remain without the issuer, the dates, the
exam code and words such as "certified":

- "CKA: Certified Kubernetes Administrator" and "Certified Kubernetes
  Administrator, 2024" are one.
- "Data Engineer" and "Data Engineer Associate" are two, and so are two
  "Fundamentals" from different issuers.
- "Agent Development Kit (ADK)" also matches "ADK".
- "AI Infrastructure: Cloud GPUs" is found in a line that lists several parts
  after "AI Infrastructure:".

### Expiry

A certification has expired when the last day its date can mean has passed: a
month counts until its end. A file without an end date never expires.

A CV still mentions an expired certification, because earning it is an
accomplishment, and says that it has expired. Its value today is the employer's
to judge. Code compares every draft and revision with the expired ones:

| In the draft | What happens |
| --- | --- |
| Named in a list, without its end date | "(issued May 2019, expired May 2022)" follows the name |
| "valid until May 2022" | Becomes "expired May 2022" |
| Named in a sentence, such as the summary, without saying so | A warning names the line; nothing is rewritten |
| Not mentioned | A warning asks for it |

- **Not asked for:** a course, one the person took out, and one whose fact is
  not marked for CVs.
- **Another year in the profile:** the check leaves that certification alone.
- **Not covered:** a certification that no imported file gave an end date.

## How to test it

```sh
pnpm vitest run packages/ingestion/src/certification-file.test.ts packages/ingestion/src/certificate-pdf.test.ts packages/application/src/career-certifications.test.ts packages/application/src/expired-certifications.test.ts apps/api/src/career-certification-routes.test.ts apps/web/src/certifications.test.tsx apps/web/src/certification-review.test.tsx
```

The tests use fictional certifications, call no model and reach no network.

## Surfaces

The API routes are at `/v1/workspaces/{id}/career-certifications`.

| Kind | Surface | What it does |
| ---- | ------- | ------------ |
| Web | Career evidence, "Certifications" | Takes files, a folder or one typed by hand with its link, says what was added, and lists the certifications with a switch to take each one out |
| API | `GET` | Lists the imported certifications and whether each has expired |
| API | `POST` | Imports one file, sent as the request body |
| API | `POST …/pdf` | Says what a certificate in PDF seems to state; saves nothing |
| API | `POST …/entries` | Adds up to 300 certifications the person typed or checked |
| API | `PUT` | Takes one out of the profile, or puts it back |

Agent tokens cannot call these routes. In sign-in mode an import needs the
record's material storage consent.

## Limits

- At most 5 MB and 300 certifications a file, and 500 for one person.
- A badge that names its details only by an address cannot be read.
- An import needs a career profile that cites at least one source.
- The source of an import stays in the career evidence after a certification
  is taken out. Building the whole profile again reads it, so delete the source
  too when it must not return.

## Related

- [Career evidence sources](career-evidence-sources.md)
- [Career profile](career-profile.md)
- [Career facts from your repositories](repository-facts.md)
