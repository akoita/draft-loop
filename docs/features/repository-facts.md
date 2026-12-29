---
status: partial
---

# Career facts from your repositories

Redakloop reads the public GitHub repositories a person turns on and adds the
career facts it finds to their profile, instead of asking for them. This page
is for an operator switching the feature on and for a developer changing it.

**Status.** Finding, reading, undo and the screen are built. The feature is
off unless the API and the worker both set
`DRAFT_LOOP_REPOSITORY_FACTS=on`. Noticing new work by itself also needs
`DRAFT_LOOP_REPOSITORY_WATCH=on` on both. A first reading with a real model
found most, not all, of the facts looked for. An operator can show the feature
to some organisations first
([feature previews](../engineering/feature-preview.md)).

## How it works

```mermaid
flowchart TD
  evidence["Career profile and<br/>text sources"] --> list["The person's list<br/>with switches"]
  account["Public repositories<br/>of their account"] --> list
  list -->|main switch and<br/>repository on| job["Queued read"]
  list --> daily["Daily check:<br/>a new commit?"]
  daily -->|yes, and the last read<br/>is a week old| job
  job --> reader["Repository reader"]
  reader -->|through the page fetcher| github["GitHub"]
  reader --> call["A few model calls<br/>under one cap"]
  call --> check{"Exact words in<br/>the document?"}
  check -->|no| refused["Left out"]
  check -->|yes| profile["New profile version<br/>with one source"]
  profile -->|undo| removed["Removed for good"]
```

### Which repositories are read

| Repository                                           | Starts |
| ---------------------------------------------------- | ------ |
| Named in the evidence, owned by the person's account | on     |
| Named in the evidence, owned by someone else         | off    |
| In the person's account, not named in the evidence   | off    |
| A fork                                               | off    |
| Added by the person with its address                 | on     |

- **The main switch starts off.** Nothing is read until the person turns it
  on. At most 10 repositories can be on.
- **Whose account.** A GitHub profile address among the profile's contact
  lines or approved links is the person's. Without one, a profile address
  counts only when the evidence names a single account.
- **When a read happens.** Once, when a repository is first on while the main
  switch is on, and whenever the person asks. With the daily check on, also by
  itself, as described next.

### How new work is noticed

- **Once a day**, the worker compares each repository's newest commit with the
  one its facts come from. This asks GitHub two questions and no model.
- **New work is read** when the last read is at least 7 days old. Until then
  the page says that new work was found and when it will be read.
- **Only what is new is read:** documentation whose content changed, and
  releases and pull requests published since, at most 60,000 characters. File
  hashes tell what changed, so no source code is requested.
- **A read that ended before it cost anything**, such as during a pause, is
  asked for again the next day. A failed one waits a week.
- **Who is checked.** Workspaces of organisations somebody used in the last 30
  days. A worker that drains and stops checks at each start; one that stays up
  looks every hour. Each workspace is still checked once a UTC day.
- **GitHub's limit** stops the check for everyone; the next start goes on with
  the workspaces that are left.

### What a read takes

- The README, documentation, package files, the newest releases, merged pull
  requests, and the dates of the person's first and last commit.
- It never requests source code, sends no credential and stops at 160,000
  characters.
- After the README and the index pages, it reads the pages they link to, a few
  of each directory at a time. Pages on running or planning the project come
  last. A page nothing links to may not be read.
- Of the design decisions a project records, it reads up to 8: the first two and
  the newest. Each is cut to its title and what was decided, and one that is
  proposed or superseded is left out.
- The model reads this in parts of at most 56,000 characters, one call after
  the other, all under the read's one cost cap. Each call is told what the
  earlier ones found.
- It leaves out any passage that looks like a secret or an instruction to a
  model, and counts it.

### What the page shows meanwhile

Repositories are read one after the other, usually in a minute or two each. The
row being read shows a moving indicator and its step: asking GitHub, looking
for facts in part 2 of 3, or adding them. The others say how many are before
them. The page asks again every 5 seconds, and a person may leave it. After 15
minutes without a new step the row says so and offers **Read now** again.

Once no read is left or needed, the page says that reading is finished, how many facts are
in the career profile, and links to it. The facts are already there, so nothing
needs confirming.

| Label            | What it means                                                       |
| ---------------- | ------------------------------------------------------------------- |
| Read             | Everything there is has been read                                   |
| Reading, Waiting | A read is under way, or comes after the others                      |
| Needs a new read | It has facts, but new work, a better reading or a failed read waits |
| Not read         | No read has finished; the line below says why                       |

**Read all that need it** asks for every repository that is on and marked Needs a
new read or Not read, and names them. It leaves out forks and repositories that
GitHub does not show or that hold no commit by the person. The limits below
apply to each read.

A repository marked Read offers **Check for new work**, which costs nothing when
it has no new commit.

### Which facts are kept

- **Exact words.** Each fact names a document and quotes it. Code refuses a
  fact whose quote or names are not in that document, whose figures are not in
  the quote, or with a part that shares no word with the quote. A part that
  goes beyond the quote in similar words can still pass.
- **The project and the person.** What the project does and what the person
  did are separate facts. Only a pull request the person opened supports the
  second. When the person worked on it comes from their first and last commit,
  with no model. How many commits they made is not kept: it says nothing about
  the work.
- **Worth.** The model marks each fact strong, useful or minor. Minor ones are
  dropped, and the strongest 40 of a read are kept.
- **Status.** The status its README gives the whole project is one fact. Alpha, beta, staging and prototype stay in the fact. Planned
  work is refused.
- **Someone else's project.** Only the person's own part is kept.
- **A contradiction.** A fact that gives another figure than one the person or
  another source put in the profile is shown with the read and never added.

### How facts enter the profile

A read saves one Markdown source with one passage per fact, and one new
profile version. The facts join the profile's own project when its name or
address matches. A reviewed profile stays reviewed.

**When something changed,** the new fact takes the place of the one an earlier
read of the same repository added: another status, another figure, or a fact the
model names as out of date. Along with news, the working period is replaced too.
Facts from other sources, and those the person wrote or reworded, are never
replaced.

A repository that was read is the main source for its shipped work: an approved
work journal note about it adds only
[the person's part and results](../reference/agent-channel.md#what-an-approved-note-adds-to-the-profile).

The career profile marks each fact a repository or an approved note added. After
an approval, the Work journal says how many facts it added and shows any figure
that differs from the profile; nothing is replaced. The mark lasts until the
whole profile is built again.

Removing a repository's facts takes them all out in one new version. A fact
the person removed, here or in the profile, never comes back from a read.

The page groups the facts: what the project is, what the person did, measured
results, how it is built, what it does and how its quality is checked.

### When the reading itself gets better

`careerRepositoryReadingVersion` is raised when a read finds clearly better
facts. The page then says so on each repository read before. Its next read takes
in everything again and replaces the facts Redakloop added, in one new profile
version. What the person wrote, reworded or removed stays as they left it. A
"never say" mark follows a fact's exact words, so a reworded fact needs a new
one. A reading cut short by the cost cap replaces nothing.

## Limits on cost

| Limit                       | Value                                     |
| --------------------------- | ----------------------------------------- |
| Model calls                 | A few per read, none without a new commit |
| One read                    | US$0.25 for all its calls together        |
| Reads by itself             | One a week per repository                 |
| One workspace in a month    | US$1                                      |
| All model calls on a pause  | The read ends as `paused`, with no call   |

The model is GPT-6.1 Terra. In sign-in mode the person's consent must name
OpenAI, or the read ends as `consent-required`.

## How to test it

```sh
pnpm vitest run packages/ingestion/src/github packages/application/src/career-repo packages/application/src/repository- apps/api/src/career-repo apps/worker/src/repository- apps/web/src/repository-facts
```

The tests use fictional repositories, call no model and reach no network.

## Surfaces

On the web, **Career evidence** shows **Facts from your code repositories**
below the documents. A server without the feature shows nothing there.

All paths start with `/v1/workspaces/{id}/career-repositories`.

| Kind | Surface                | What it does                                              |
| ---- | ---------------------- | --------------------------------------------------------- |
| API  | `GET`                  | The list, the switches, each last read and its facts      |
| API  | `PUT`                  | Turns the feature or one repository on or off, or adds one |
| API  | `POST /search`         | Lists the account's public repositories on GitHub         |
| API  | `POST /reads`          | Reads one repository now, or several in turn              |
| API  | `POST /facts-removal`  | Takes one repository's facts out of the profile           |

Agent tokens cannot call these routes: what may be read is the person's
choice.

## Limits

- Only public GitHub repositories. A private one answers as if it did not
  exist.
- GitHub allows 60 unauthenticated requests an hour from one address, and a
  read takes about 8. Past that a search answers 503 `github_busy` and a read
  ends as `github-busy`. The daily check takes 2 for each repository.
- An address found only in a PDF or Word file counts once the career profile
  holds it, since the API never parses those files.
- A read needs a career profile that cites at least one source.
- The source of a read stays in the career evidence after its facts are
  removed. Building the whole profile again reads it, so delete the source too
  when its facts must not return.
- An accomplishment list that already exists does not gain the new facts until
  it is extended or built again.

## Related

- [Career evidence sources](career-evidence-sources.md)
- [Career profile](career-profile.md)
- [Hosted service architecture](../architecture/hosted-service.md)
