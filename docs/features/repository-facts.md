---
status: partial
---

# Career facts from your repositories

Redakloop finds the public GitHub repositories your career evidence names, so
it can read them for career facts instead of asking you. This page is for an
operator switching the feature on and for a developer changing it.

**Status.** Finding repositories and choosing which may be read works over the
API. Turning what was read into profile facts (#4201) and the screen (#4202)
are not built yet. The feature is off unless the server sets
`DRAFT_LOOP_REPOSITORY_FACTS=on`.

## How it works

```mermaid
flowchart LR
  evidence["Career profile and<br/>text sources"] --> addresses["GitHub addresses<br/>they name"]
  addresses --> list["The person's list<br/>with switches"]
  account["Public repositories<br/>of their account"] --> list
  list -->|main switch and<br/>repository on| reader["Repository reader"]
  reader -->|one hop at a time| fetcher["Page fetcher"]
  fetcher --> github["GitHub"]
```

| Repository                                                     | Starts |
| -------------------------------------------------------------- | ------ |
| Named in the evidence, owned by the person's account           | on     |
| Named in the evidence, owned by someone else                   | off    |
| In the person's account, not named in the evidence             | off    |
| A fork                                                         | off    |
| Added by the person with its address                           | on     |

- **The main switch starts off.** Nothing is read until the person turns it
  on. At most 10 repositories can be on.
- **Whose account.** A GitHub profile address among the profile's contact
  lines or approved links is the person's. Without one, a profile address
  counts only when the evidence names a single account.
- **What a read takes.** The README, documentation, package files, the newest
  releases, merged pull requests, and the person's counted commits and dates.
  It never requests source code, sends no credential and stops at 160,000
  characters.
- **What a read leaves out.** Any passage that looks like a secret or an
  instruction to a model.

## How to test it

```sh
pnpm vitest run packages/ingestion/src/github packages/application/src/career-repo apps/api/src/career-repo
```

The tests use fictional repositories and reach no network.

## Surfaces

| Kind | Surface                                                                       |
| ---- | ----------------------------------------------------------------------------- |
| API  | `GET /v1/workspaces/{id}/career-repositories` (the list and switches)         |
| API  | `PUT /v1/workspaces/{id}/career-repositories` (switch one, or add an address) |
| API  | `POST /v1/workspaces/{id}/career-repositories/search` (ask GitHub)            |

Agent tokens cannot call these routes: which repositories may be read is the
person's choice.

## Limits

- Only public GitHub repositories. A private one answers as if it did not
  exist.
- GitHub allows 60 unauthenticated requests an hour from one address, and a
  read takes about 8. Past that a search answers 503 `github_busy`.
- An address found only in a PDF or Word file counts once the career profile
  holds it, since the API never parses those files.

## Related

- [Career evidence sources](career-evidence-sources.md)
- [Career profile](career-profile.md)
- [Hosted service architecture](../architecture/hosted-service.md)
