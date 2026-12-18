# Connect Redakloop to your assistant

This page is for a candidate who wants Claude, ChatGPT or another assistant to
work with their Redakloop account. It says what the assistant can do, what it
sees, and how to stop it.

The hosted service exposes Redakloop at `https://mcp.redakloop.com/mcp`.
You need only that address: the assistant registers its own OAuth client and
sends you to the Redakloop sign-in page. A
[self-hosted server](agent-channel.md#set-it-up) uses an agent token.

## How it works

```mermaid
flowchart LR
  you[You, in your assistant] --> add[Add Redakloop as a connector]
  add --> sign[Sign in to Redakloop]
  sign --> grant[Choose what the assistant may do]
  grant --> use[Ask the assistant to use Redakloop]
  use --> decide[Approve and export in Redakloop]
```

1. Add Redakloop in your assistant's connector settings, with the address
   above:
   - **ChatGPT:** **Plugins**, **+**, then **Add custom MCP server**.
   - **Claude app:** open Redakloop in the
     [Claude connector directory](https://claude.ai/directory/connectors/redakloop)
     and connect it. **Add custom connector** in its settings, with the address
     above, also works.
   - **Claude Code and Codex:** run the command in the table below.

   Choose OAuth if asked, and leave the client ID and secret empty.

2. Sign in with your Redakloop account, or choose **Continue with Claude**
   ([Sign in with Claude](sign-in-with-claude.md)). The assistant never sees
   your password.
3. Choose what the assistant may do. Each choice is a permission below.
4. Ask in plain words, such as "list my job applications in Redakloop".

An assistant cannot create a Redakloop account. Sign up in Redakloop first.

### Claude Code and Codex in one command

| Agent                   | Command                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Claude Code, plugin     | `/plugin install redakloop-hosted --marketplace akoita/draft-loop`, then `/mcp` and **Authenticate**        |
| Claude Code, tools only | `claude mcp add --transport http redakloop https://mcp.redakloop.com/mcp`, then `/mcp` and **Authenticate** |
| Codex                   | `codex mcp add redakloop --url https://mcp.redakloop.com/mcp`, then `codex mcp login redakloop`             |

The plugin also adds the Redakloop skills, such as `/redakloop-hosted:status`.
On Claude Code before 2.1.275, run `/plugin marketplace add akoita/draft-loop`
first, then `/plugin install redakloop-hosted@redakloop`. A browser opens on
the Redakloop sign-in page; on a machine without one, Codex takes
`codex mcp login redakloop --no-browser` and prints the address to open.

## What each permission allows

| Permission            | Asked by default | The assistant can                                                              |
| --------------------- | ---------------- | ------------------------------------------------------------------------------ |
| Work journal          | Yes              | Record notable work as a note you review, and list its notes by title          |
| Read applications     | Yes              | List your job applications, read a job description and follow a CV run         |
| Add jobs              | Yes              | Add a job application from a job description you paste                         |
| Read CVs and drafts   | No               | Read a CV you exported and your saved cover letters and interview preparation  |
| Start runs and drafts | No               | Start a CV run and draft a cover letter or interview questions, within a limit |

The tool behind each permission is listed in the
[agent channel reference](agent-channel.md#job-applications-and-runs).

## What always stays with you

The assistant can never do these, whatever you grant:

- Approve a draft, decide a critic's finding or edit a draft.
- Export a document.
- Give or withdraw consent, or erase data.
- Change models, budgets, members or any setting.
- Read your career evidence, an open draft or its findings.
- Fetch a job page from the web. It adds a job only from pasted text.

## Spending

Starting a CV run or a draft costs model usage on your account. The first
time your assistant starts one, it gets a limit of $5 a month. To change it:

1. In Redakloop, open **Settings > Agents**.
2. Under **Connected agents**, find your assistant's row. An assistant that
   registered itself is named **Connected assistant**.
3. Change its monthly limit in US dollars and save it, or remove it. Without
   a limit the assistant starts nothing, and it gets no new default.

Each run
counts at your workspace's cost limit per run, and each draft at its cost
cap, so the limit is never passed. Your plan and credits still apply.

## What your assistant's provider sees

Everything a Redakloop tool returns is read by your assistant's model, under
your own account with that provider. Redakloop limits what a tool returns:

- A list returns titles, dates and status, not whole documents.
- Reading a CV or a saved draft needs the permission you add yourself.
- No tool returns your career evidence, an open draft or its findings.
- A saved draft is returned without the career facts it cites.

Redakloop keeps your data on its own service. A directory that lists
Redakloop stores none of it. The assistant's provider handles what it reads
under its own privacy terms.

## Stop or change the connection

| To                               | Do this                                                                |
| -------------------------------- | ---------------------------------------------------------------------- |
| Stop the assistant from spending | In Settings > Agents, select **Stop spending** for it                  |
| Change what it may do            | Disconnect it in your assistant, then connect again with other choices |
| Disconnect it                    | Remove Redakloop in your assistant's connector settings                |

Not built yet: a list of connected assistants in Redakloop with a disconnect
button. Until then, removing the connector in the assistant is the way to
disconnect.

## When it fails

| The assistant says                        | What to do                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| It was not granted a permission           | Connect again and add that permission                                                                            |
| It has no monthly spend cap               | Set its limit in Settings > Agents (you removed it)                                                              |
| It reached its monthly cap                | Raise the limit, or wait for next month                                                                          |
| This sign-in has no Redakloop account yet | Finish sign-up at redakloop.com with that sign-in, then ask again; or reconnect with the sign-in you already use |
| It needs an export to read your CV        | Approve the CV and export it in Redakloop                                                                        |

## Related

- [Agent channel](agent-channel.md) for the tools, scopes and server settings
- [Privacy policy](../legal/README.md), published at `/legal/privacy` on the service
