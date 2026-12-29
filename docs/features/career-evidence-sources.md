---
status: available
---

# Career evidence sources

Career evidence is the material every draft is grounded in: your own files,
text you paste and the pull requests you merged. This page is for a candidate
adding evidence and for a developer changing how it is taken in.

## Where it runs

On every server: self-hosted, hosted and the desktop client over it.

## How to use it

1. Open **Career evidence** and choose **Add documents**, or drop files on the
   box. Several files go in at once, and a refused one says why. Redakloop takes PDF,
   DOCX, Markdown and text files, and pull request lists as JSON or CSV.
   A file with the same name and type as one already there replaces it.
2. Or choose **Paste text**, give an optional title and save. The text is
   stored as one more source, named `<title>.txt`.
3. **Your documents** lists each source with the date it was added, its
   injection screening and a **Download** button, quarantined files first,
   then the newest. **Earlier
   versions** under a file holds what newer files replaced; see
   [Replacing a file](#replacing-a-file).
4. **Advanced options**, folded at the bottom of the card, holds what most
   people never need: correcting what each source is, choosing or creating a
   knowledge base and the private-section rules. The folded line names what
   is not at its default, such as "2 private-section rules". Redakloop creates one knowledge
   base for you on the first add, so you can leave this closed. On Simple and
   Guided display it says **Chosen for you: All your documents are kept
   together**, and **Change** opens the knowledge base controls.

Every source is screened for hidden instructions before a run may use it; see
[Sensitivity and screening](sensitivity-and-screening.md). Imported pull
requests start `sensitive`, with one private-section rule per repository that
you can lower to **Always allow**.

## Find your way on a long page

Your documents, Code repositories, Certifications, Career interview and Work
journal are sections you can fold.

- **Fold.** Press a section's name. Its count stays visible, and this browser
  remembers what you folded.
- **Short lists.** A long list shows its first five rows, or three notes in the
  Work journal. **Show all** opens the rest.
- **Jump.** The menu lists the page's sections under **Career evidence**, and
  one press opens a section and goes to it. On a phone or a small window the
  same links stay at the top of the page.

Only sections your server offers to your account are listed. An empty one stays,
since it is where you add the first item.

## Replacing a file

Add the newer file under the same name. New runs read only the newer one, and
the career profile says it is behind until you rebuild and review it.

- The older file stays stored, and past runs keep the version they read.
- To go back, download it from **Earlier versions** and add it again.
- Letter case does not matter. If several files share the name, the newest is
  replaced and the others stay.
- Pasted text never replaces anything, and neither does an API upload without
  `replaceSameName=true`.

## Code project cards

A project card is a short, cited summary of one code repository, never its
code. It holds the purpose, your role, the stack, your own commit counts and
dates counted from git, scale signals such as releases and CI, and highlights
that each cite a file or pull request.

- A card waits as a pending note in the **Work journal** until you approve
  it. Only then does it become a source of the `project` kind.
- A `private` card carries no links and is approved as `sensitive` by default,
  so no run sends it to a provider without your consent.
- A card holding a key-like string or any email address is refused. Other
  contributors appear only as a count.

An agent with the `evidence:write` scope files a card with the MCP tool
`add_project`, after showing it to you
([agent channel](../reference/agent-channel.md#code-projects-as-evidence)).
In Claude Code or Codex, the `/add-project` skill does this for the current
repository. Without an agent, `draft-loop evidence add-repo <path> --email
<email>` prints the counted fields as JSON.
The Work journal shows the card's counts and each highlight's source, so you
can check them before you approve.

In a CV, an approved card the job values becomes one line in a **Projects**
section, with bullets that cite the card. A public card's line carries its
repository or live link; a private card's line carries none. A number in the
CV must match the card's count exactly, or validation flags it.

## How to test it

- Walk steps 2 and 3 of the [local server stack](../operations/local-server-stack.md)
  with fictional files; the stack calls no provider.
- Focused tests: `apps/api/src/knowledge-routes.test.ts`,
  `packages/application/src/project-card.test.ts`,
  `packages/ui/src/career-evidence-card.test.tsx` and
  `apps/web/src/evidence-panels.test.tsx`.

## Surfaces

| Kind   | Surface                                                                    |
| ------ | -------------------------------------------------------------------------- |
| Screen | Career evidence card and **Your documents** panel                           |
| API    | `GET`/`POST /v1/knowledge-bases/{id}/sources`                              |
| API    | `GET /v1/knowledge-bases/{id}/sources/{sourceId}/file` (download)          |
| API    | `PUT /v1/workspaces/{id}/knowledge-selection` (bases a run uses)           |
| API    | `POST /v1/workspaces/{id}/work-journal/projects` (a project card)          |
| MCP    | `add_project`; the [work journal](../reference/agent-channel.md) adds notes |

## Limits

- **Download everything** holds the latest version of each file as a document.
- A download of a pull request list returns the
  Markdown it was stored as, not the original JSON or CSV.
- A member cannot download quarantined material; an owner or admin can.
- A source cannot be edited or deleted from the screen yet, only replaced.

## Related

- [Candidate evidence architecture](../architecture/candidate-evidence.md)
- [Career profile](career-profile.md), built from these sources
