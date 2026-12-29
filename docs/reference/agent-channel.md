# Agent channel: agents in Redakloop

An agent here is any AI assistant that pairs a model with a harness able to
call tools over MCP. Claude Code and Codex are the examples this page sets up;
another MCP-capable agent uses the copied configuration.

**For users:** the short setup steps, the permissions and how to revoke a
token are in the user guide's
[Advanced: connect an agent](../../packages/user-guide/src/guide-en.ts)
section. The service serves it at `/guide/#connect-agent`, and Settings >
Agents links to it. This page is the developer reference.

The candidate's agent can record notable work it helped ship, such as a
payments integration or a database migration, as a note in Redakloop's work
journal. A note is evidence for review, never a CV claim: it waits as pending
until the candidate approves it on the Career evidence page or from the CLI.
The design is [ADR 0011, D17](../adr/0011-client-server-version.md#d17-agent-channel-an-mcp-server).

The channel is `redakloop-mcp`, a stdio MCP server that calls the
[self-hosted server](../operations/self-hosted.md)'s API with an agent token.
An agent token reaches one workspace, and only the scopes ticked when it was
created: `journal` (file notes and list their titles), `applications:read`,
`jobs:write`, `drafts:read`, `runs:start`, `evidence:write`,
`profile:suggest`, `review:read` and `review:decide`. Every other route refuses it.
Candidate data stays on your machine. Without the self-hosted stack, there is
nothing for it to call: the CLI-only path is not served.

The command was `draftloop-mcp` before the product became Redakloop. That name
still starts the same server, and `redakloop-mcp init` replaces the server entry
and hook an earlier `draftloop-mcp init` wrote.

Real Claude Code sessions walked this setup on 2026-11-04: the
[work journal walk](../evaluation/work-journal-walk.md) and the
[agent token walk](../evaluation/agent-token-walk.md) list what passed and the
open defects. The [plugin walk](../evaluation/agent-plugin-walk.md) of
2026-11-07 installed the plugin and called every tool.

## Set it up

You need a running [self-hosted server](../operations/self-hosted.md) and
`redakloop-mcp` on your `PATH` (step 1 below). Then pick one way:

| Way                    | For                     | What it adds                                        |
| ---------------------- | ----------------------- | --------------------------------------------------- |
| The Claude Code plugin | Claude Code             | The tools, the [commands](#commands), the hooks     |
| A copied configuration | Claude Code, Codex, any | The tools only                                      |
| `redakloop-mcp init`   | Claude Code, Codex      | The tools, `/log-work` and the hook, in one project |

The Agents section of Settings shows the first two and
holds the **Accept notes from agents** button; the Work journal panel links
to it. Once notes are accepted, a second row, **Notes about work without a
pull request**, is on by default; **Only shipped work** turns it off.

1. Put `redakloop-mcp` on your `PATH` from a clone of this repository. Run the
   link from inside `apps/mcp`: `pnpm --dir apps/mcp link --global` links the
   root package instead.

   ```text
   pnpm install
   cd apps/mcp
   pnpm link --global
   redakloop-mcp --help
   ```

   If pnpm answers `ERR_PNPM_NO_GLOBAL_BIN_DIR`, run `npm link` in the same
   folder instead, or run `pnpm setup`, open a new shell, and link again. The
   last command prints the tool's usage.

   With nvm, the link lands in the folder of the Node version that was active.
   Claude Code starts `redakloop-mcp` from its own shell, so that shell must
   find both `claude` and `redakloop-mcp`: use one Node version for both, or
   put both versions' `bin` folders on `PATH`.

2. Under **Agents** in Settings, turn on **Accept notes from
   agents**; the server refuses notes while intake is off. Then, in the same
   section, open **Connect an agent** and select **Create agent
   token**. The three scopes the plugin uses are ticked by default; untick
   any the agent should not have. **Read CVs and drafts** stays unticked
   until you choose to share your exported CVs and saved drafts.
3. Pick your agent's tab and copy what it shows:

   | Tab                     | What to do                                                                                                    |
   | ----------------------- | ------------------------------------------------------------------------------------------------------------- |
   | Claude Code plugin      | Run the two `/plugin` lines in Claude Code, then `redakloop-mcp save-token` in a terminal and paste the token |
   | Claude Code             | Run the `claude mcp add --scope user` command, which holds the token, in a terminal                           |
   | Codex                   | Add the table, which holds the token, to `~/.codex/config.toml`                                               |
   | Other MCP agents (JSON) | Add the entry, which holds the token, to the agent's `mcpServers` file                                        |

   `save-token` reads the token from standard input, so it stays out of your
   shell history, and keeps it in `~/.config/draftloop/agent-token`
   (`%APPDATA%\draftloop\agent-token` on Windows). The
   plugin's server reads it there and calls `http://127.0.0.1:8080` unless
   `DRAFT_LOOP_SERVER_URL` names another address. Export it before you start
   Claude Code, for example `http://127.0.0.1:8081` for a clone's stack.

The token is shown once. Keep it in your user settings, never in a project file
you commit. The section lists the active tokens with their scopes and revokes
each one.

The desktop client shows its server's screens, so it offers the same steps when
connected to a self-hosted server. On the hosted service, a signed-in member
creates tokens the same way. Such a token ends with `.` and the organisation's
id, and acts as the member who created it: it stops working when that member
leaves the organisation, and record access and credits apply as for them.

### Install it in another agent

`plugins/redakloop` is also an
[Agent Plugins 1.0.0](https://agent-plugins.org/specification) package. An
agent that reads that format installs it from the folder and gets the tools
and the skills, but not the Stop hook, which is Claude Code's own.

| File                                                | Read by                     |
| --------------------------------------------------- | --------------------------- |
| `plugin.json`, `mcp.json`, `skills/`                | Agents that read the format |
| `.claude-plugin/plugin.json`, `.mcp.json`, `hooks/` | Claude Code                 |

The portable `mcp.json` sets no server address, because the format expands no
variables. `redakloop-mcp` then calls `http://127.0.0.1:8080`, or the address
in `DRAFT_LOOP_SERVER_URL` if your agent passes its environment on. Save the
token with `redakloop-mcp save-token` as for the Claude Code plugin.

### Set it up with `init`

`init` writes the project's files, including the `/log-work` skill and, for
Claude Code, the Stop hook. With `redakloop-mcp` on your `PATH` and intake on:

1. In the project whose work you want to record, run `init` for your agent,
   with the owner token for that one command only:

   ```text
   DRAFT_LOOP_SERVER_TOKEN="$(draft-loop-server token)" redakloop-mcp init --host claude-code
   ```

   Use `--host codex` or `--host generic` for the other hosts, and add
   `--hook` for Claude Code's Stop hook. `init` writes the project's files,
   asks the server for an agent token and saves it in your configuration
   folder, then prints `issued: agent token dlat_..., saved to ...`.

2. Start the agent from a shell without the owner token. `redakloop-mcp`
   sends the saved agent token.

`init` merges into existing files, and running it again changes nothing in
them; it issues a new agent token each time. The files hold only names: no
token and no path of your machine is written.

If `init` prints `No agent token issued`, follow the line it prints. A server
older than `server-v0.15.0` issues none: upgrade it, or keep the owner token
in `DRAFT_LOOP_SERVER_TOKEN` as before, which still works.

| Host            | Server entry         | Instructions | Skill                              |
| --------------- | -------------------- | ------------ | ---------------------------------- |
| Claude Code     | `.mcp.json`          | `CLAUDE.md`  | `.claude/skills/log-work/SKILL.md` |
| Codex           | `.codex/config.toml` | `AGENTS.md`  | `.agents/skills/log-work/SKILL.md` |
| Other MCP hosts | `.mcp.json`          | `AGENTS.md`  | `.agents/skills/log-work/SKILL.md` |

Codex reads a project's `.codex/config.toml` only in a trusted project; copy
the marked block into `~/.codex/config.toml` otherwise.

`init --host codex` also adds the Stop hook to `.codex/hooks.json`. Codex runs
it only after you trust it: type `/hooks` in Codex and trust
`redakloop-mcp hook stop`. The hook reads Codex's transcript and behaves as it
does in Claude Code. To give Codex the rule, the skills and the hook in every
project, not one, run:

```text
redakloop-mcp init --host codex --user
```

It merges the work journal rule into `~/.codex/AGENTS.md`, writes the
`/log-work`, `/log-session` and `/add-project` skills to `~/.agents/skills`,
and adds the Stop hook to `~/.codex/hooks.json`. It issues no token
and leaves `~/.codex/config.toml` alone, so the server entry you copied from
Settings stays the only one. Running it again changes nothing.

The server reads its token, in order, from `DRAFT_LOOP_SERVER_TOKEN_FILE`, the
saved agent token, then `DRAFT_LOOP_SERVER_TOKEN`. The saved token is in
`$XDG_CONFIG_HOME/draftloop/agent-token`, by default
`~/.config/draftloop/agent-token`, or `%APPDATA%\draftloop\agent-token` on
Windows.

| Variable                      | Default                 | Meaning                                                                      |
| ----------------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| `DRAFT_LOOP_SERVER_URL`       | `http://127.0.0.1:8080` | The self-hosted server's address                                             |
| `DRAFT_LOOP_SERVER_TOKEN`     | none                    | For `init`, the owner token; for the server, a token used when none is saved |
| `DRAFT_LOOP_SERVER_WORKSPACE` | `owner`                 | The workspace that receives the notes                                        |

### Revoke an agent token

An agent token expires 90 days after it is issued; create a new one under
Agents or run `init` again. A workspace holds at most 20 active tokens. Each
active token is a row of **Connected agents** in Agents; select
**Disconnect** on its row and confirm. A revoked token is refused at once and
the others keep working. From a terminal, the owner lists and revokes them
through the API:

```text
export DRAFT_LOOP_SERVER_TOKEN="$(draft-loop-server token)"
curl -s -H "authorization: Bearer $DRAFT_LOOP_SERVER_TOKEN" http://127.0.0.1:8080/v1/workspaces/owner/agent-tokens
curl -s -X DELETE -H "authorization: Bearer $DRAFT_LOOP_SERVER_TOKEN" http://127.0.0.1:8080/v1/workspaces/owner/agent-tokens/dlat_ID
```

Replace `dlat_ID` with the id the list shows; `active` is false once a token
is revoked or expired. Each note names the agent token that filed it.
To review everything one token filed or amended, such as after revoking it:

```text
curl -s -H "authorization: Bearer $DRAFT_LOOP_SERVER_TOKEN" "http://127.0.0.1:8080/v1/workspaces/owner/work-journal/notes?fields=summary&agent_token_id=dlat_ID"
```

Run `init` again to issue a new one. The
[agent token audit](../security/agent-token-audit.md) lists every rule.

### The `/log-work` and `/log-session` skills and the Stop hook

- **`/log-session`** ("journal this") records what the current session
  resolved or explained, with or without a pull request: one note per topic
  that passes the guide's four tests, with its `outcome` and `verified_by`,
  amending a pending note on the same topic. `init` writes it for every host,
  and both plugins ship it.
- **`/log-work`** takes an optional date range, lists what was merged on the
  default branch from the local git history, and records each notable piece
  once, after `list_work` shows it is not already recorded.
- **`/add-project`** turns the current repository into a
  [project card](#code-projects-as-evidence). It asks for the candidate's
  commit emails, role and visibility, counts with `draft-loop evidence
add-repo` or `git log`, reads only allowlisted files, shows the card, and
  calls `add_project` after the candidate says yes. `init` writes it beside
  `/log-work` for Claude Code and Codex.
- **The Stop hook** (Claude Code: the plugin, or `init --hook`; Codex:
  `init --host codex`) fires
  when a turn merged work without calling `record_work` or `list_work`:
  `gh pr merge`, a push to `main` or `master`, or a `merge_pull_request` tool
  call. A push to a feature branch stays quiet. What it does depends on
  `REDAKLOOP_JOURNAL_HOOK`, read from the environment Claude Code starts in:

  | Value              | What happens                                                                                             |
  | ------------------ | -------------------------------------------------------------------------------------------------------- |
  | `record` (default) | The agent continues the turn once: it calls `list_work`, then records each notable piece or says none is |
  | `advise`           | The person sees one line suggesting `/log-work`; the agent does not                                      |
  | `off`              | Nothing                                                                                                  |

  The hook never fails the turn and never continues it twice. Every note it
  leads to still waits for the candidate's review.

  With `REDAKLOOP_JOURNAL_SCOPE=skills` (the default) the hook also takes a
  **checkpoint** for work without a pull request. It asks when, since the
  session's last checkpoint, there were at least 20 tool calls over at least
  20 minutes, the journal was not checked, and the last exchange shows
  closure: the person says it works or is fixed, or the agent states a
  confirmed cause or a working setup. The agent then applies the guide's four
  tests and records, amends or ends silently. A session is asked at most once
  an hour; the times are kept in
  `$XDG_STATE_HOME/redakloop/journal-checkpoints.json` (default
  `~/.local/state`). `REDAKLOOP_JOURNAL_SCOPE=merges` keeps only the merge
  trigger, and `advise` shows the person a line suggesting "journal this".

  Two switches leave work out. A `<!-- redakloop:journal off -->` line in a
  repository's `AGENTS.md` or `CLAUDE.md` silences both triggers there, for
  employer or client code. "Don't journal this session" in the session
  silences the checkpoint until it ends.

- **The SessionStart hook** (the plugin only) runs when a Claude Code session
  starts or is cleared in a git repository. It counts first-parent commits on
  the default branch since the newest note for the project, named after the
  repository's folder: at most 30 days back, 14 without a note. If some are
  missing, the agent is told to offer `/redakloop:log-work since <date>`, so
  work merged in a cloud session, on GitHub or by another agent is caught.
  `advise` shows the person that line instead and `off` silences it. Without
  a token, with intake off or with the server out of reach, it stays quiet.

## What the agent records

The tools are `record_work`, which files a note, and `list_work`, which lists
notes by title, dates, technologies and status, never summaries or links. The
rule travels with the server, in the tool description, the
`draftloop://work-journal/guide` resource and the `log-notable-work` prompt.

- **Resolved or understood, with or without a pull request.** A note
  passes four tests: a skill a job asks for, closed with proof, the
  candidate's own part, and not recorded yet.
- **The repository leads for merged work.** `list_work` with a project answers
  `repositories_read`, the public repositories of that name Redakloop reads for
  [career facts](../features/repository-facts.md). For those, a note about
  merged work holds only what the repository cannot show: the candidate's
  reasons, own part or a measured result. Work that is private, or resolved
  without a merge, is noted as usual. The session-start hook offers no catch-up
  there.
- **Outcome caps the claim.** `outcome` is `shipped` (the default), `fixed`,
  `diagnosed`, `configured` or `decided`. Every outcome but `shipped` needs
  `verified_by`, one sentence on how it was checked, or the server refuses
  it with `outcome_without_proof`. The approved source tells the writer the
  strongest verb allowed, so a diagnosis never reads as "built".
- **The candidate can accept only shipped work.** With **Notes about work
  without a pull request** off, the server refuses every other outcome with
  `403` `outcome_not_accepted` and keeps the notes already waiting. The
  setting is `accepts_without_pull_request` on the intake route.
- **One note per topic.** `dedupe_key` is `topic:<repository>/<short-slug>`,
  and later work on the topic amends the pending note. A small unrelated
  change gets its own note or none, never a place in a bigger one.
- **Summaries read as evidence:** the problem, what the candidate decided or
  did in plain words, and the outcome or scale, never a log of the agent's
  steps. Library names go in `technologies`.
- **Never record** typo fixes, formatting, dependency bumps, refactors without
  an outcome, open or abandoned work, or work the candidate did not take part
  in.
- **Never include** keys, tokens, passwords, connection strings, customer or
  personal data, or private document text. The server refuses a note that
  looks like it holds a secret, and refuses with `internal_identifier` a note
  whose words name an IP address, a private host, a cloud resource path or a
  service account. Work without a pull request defaults to `private`.
- **The role is stated as it was:** designed, implemented, directed or
  reviewed.

## Code projects as evidence

With `evidence:write`, the agent files a **project card** about one repository
it read on the candidate's machine, with `add_project`. The card is a short,
cited summary, never code. It waits in the Work journal like a note, and
becomes a `project` source only once the candidate approves it
([Career evidence sources](../features/career-evidence-sources.md#code-project-cards)).

The rule travels in the tool description and `draftloop://projects/guide`:

- **Ask first:** the candidate's commit emails, role (`sole-author`, `lead`
  or `contributor`) and whether the repository is public or private. Show the
  card and get a yes before sending it.
- **Count, never estimate:** own commits with `git log --author`, the total
  with `git rev-list --count HEAD`, dates from the candidate's own commits,
  other contributors as a count.
- **Read only** the README, docs Markdown, manifests, Dockerfiles, Terraform,
  release notes and the candidate's own commit and pull request titles.
- **Never send** code, file contents, keys or any email address. A private
  repository's card carries no links.

The server refuses a card with a content-free code: `invalid_card`,
`secret_like_content`, `contributor_identity`, `private_card_with_links` or
`link_not_https`, and a body over 32 KB.

### When a tool call fails

A failed call answers `isError` with one JSON object:
`{"error": {"code", "message", "fields", "retryable"}}`. The message is one
sentence, and `fields` names the note fields to fix.

| `retryable` | When                                                                                         | What the agent does              |
| ----------- | -------------------------------------------------------------------------------------------- | -------------------------------- |
| `true`      | The server is unreachable, or answers 408, 425, 429, 500, 502, 503 or 504                    | Tries the same call again later  |
| `false`     | Validation, permission, not found, conflict, no token (`not_signed_in`), or `internal_error` | Fixes the input or asks the user |

## Suggesting career profile updates

With `profile:suggest`, the agent reads the candidate's newest reviewed career
profile with `get_profile`. Facts the candidate marked never-say are left out,
and only counted. The agent then files one change at a time with
`suggest_profile_update`: add a fact, correct a value, retire a fact, set a
usage level or confirm a fact. Each change quotes the words behind it and says
whether the candidate said them or the agent read them.

A suggestion waits on the Career profile page with the others
([Suggested profile updates](../features/career-profile.md)). Only the
candidate accepts, edits or rejects it; the decision routes refuse agent
tokens. `list_profile_suggestions` shows what the token filed and how each
stands.

`get_accomplishment_ledger` reads the ledger of the reviewed profile (hosted
service only): every accomplishment with its role, part, scale, outcome and
consequence, each field quoted from evidence or marked as an inference. An
entry that names, quotes or reads from a never-say fact is left out and
counted; `stale` says a newer profile version was reviewed since.

The server refuses with a content-free code: `fact_not_found`,
`target_required`, `target_not_allowed`, `secret_like_content`,
`flagged_content` (text that reads like instructions to a model),
`no_reviewed_profile` and `rate_limited` (20 an hour per token, 100 pending per
profile). A repeat answers `duplicate`, and a change the candidate rejected
answers `previously_rejected`.

## Job applications and runs

With the matching scopes, the agent can also see the candidate's job
applications, read the job description one keeps, and add one. With
`drafts:read`, it reads what the candidate already exported or saved. With
`review:read`, it reads a run's review: the draft waiting for approval, its
findings and why approval is blocked. With `review:decide`, it records the
decisions and edits the candidate asks for: each is logged as the agent's,
can be changed until approval, and a rejection or a known gap carries the
candidate's reason. It can also ask for another round, pause, resume or
stop the run. An agent records at most 200 decisions an hour. No tool
returns career evidence, and approving stays with the candidate.

| Tool                        | Scope               | What it does                                                                                                                                 |
| --------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_applications`         | `applications:read` | Lists applications with status, folder, latest run and `next_step`; archived on request                                                      |
| `get_application`           | `applications:read` | Reads one application by id                                                                                                                  |
| `get_job_text`              | `applications:read` | Reads the job text an application keeps, or its page's address and copy, with how the newest brief read the posting                          |
| `get_run_status`            | `applications:read` | Says where a CV run stands and what waits for the candidate                                                                                  |
| `get_credits`               | `applications:read` | Says how many credits are left this period and, for a run, what it cost; buying stays in Redakloop                                           |
| `add_job`                   | `jobs:write`        | Adds an application from a job description pasted as text                                                                                    |
| `get_cv`                    | `drafts:read`       | Reads the exported CV the application uses, as Markdown                                                                                      |
| `list_materials`            | `drafts:read`       | Lists saved cover letters, interview guides and question sets, without text                                                                  |
| `get_material`              | `drafts:read`       | Reads one saved letter, guide or question set, without its cited facts or a guide's never-say list                                           |
| `get_requirement_evidence`  | `drafts:read`       | Lists which of the candidate's sources support each job requirement of a run, with lines, match type and grade, never their text             |
| `get_review`                | `review:read`       | Says whether a run can be approved and why not, lists findings needing a decision (blocking first) and the draft under review with block ids |
| `get_findings_report`       | `review:read`       | Gives every round's findings, decisions and coverage with evidence references, as JSON or Markdown, at any moment of a run; no draft text    |
| `decide_findings`           | `review:decide`     | Records the candidate's accept, reject, defer, known-gap or reopen decisions on findings, with their reason for reject and known gap         |
| `edit_draft_block`          | `review:decide`     | Replaces one block of the draft under review at the candidate's request; the critic does not review it                                       |
| `request_revision`          | `review:decide`     | Asks for another round with the candidate's direction; reserves a run's cost limit against the spend cap. `extra_round` buys a round past the limits with the candidate's credits, at the price `get_review` names                                     |
| `pause_run`, `resume_run`   | `review:decide`     | Pauses a working run or resumes a paused one                                                                                                 |
| `stop_run`                  | `review:decide`     | Stops a run for good, after the candidate confirms                                                                                           |
| `return_to_checked_version` | `review:decide`     | Brings back a run's last checked version when the newer one was never critiqued; spends nothing                                              |
| `estimate_run`              | `runs:start`        | Gives a run's fixed price, says in `revision_likely` whether its cost limit probably leaves room for a revision, says what remains of the token's monthly spend cap, and passes on a recorded evaluation of the writer below the recall bar, and says in `career_profile_note` when the career profile is behind the documents     |
| `start_cv_run`              | `runs:start`        | Starts a CV run on the newest reviewed brief and the newest reviewed career profile, within the cap                                          |
| `draft_cover_letter`        | `runs:start`        | Drafts and saves a cover letter, within the cap                                                                                              |
| `draft_interview_prep`      | `runs:start`        | Drafts and saves interview questions with talking points, within the cap                                                                     |
| `get_cover_letter_kit`      | `runs:start`        | Prepares and saves a cover letter writing kit with its cited facts, never a letter, within the cap                                           |
| `check_cover_letter`        | `runs:start`        | Checks a letter the candidate wrote: unsupported claims, unanswered requirements, machine-sounding wording; stores nothing, within the cap   |
| `get_cv_material` | `cv:write` | Prototype, only with `DRAFT_LOOP_ASSISTANT_CV=on`: gives the job, the candidate's rules and their career passages, page by page, for a CV the agent writes itself |
| `submit_cv` | `cv:write` | Prototype, same setting: checks that CV by code and, when the candidate asks to save it, starts a run that reviews it once; saving also needs `runs:start` |
| `send_feedback`             | `journal`           | Passes the candidate's own note about Redakloop to the people who run it                                                                     |
| `add_project`               | `evidence:write`    | Files a project card about one repository, pending the candidate's approval                                                                  |
| `get_profile`               | `profile:suggest`   | Reads the reviewed career profile with fact ids, without the facts marked never-say                                                          |
| `suggest_profile_update`    | `profile:suggest`   | Files one change to the profile with the words behind it, pending the candidate's decision                                                   |
| `list_profile_suggestions`  | `profile:suggest`   | Lists the suggestions this token filed and their status                                                                                      |
| `get_accomplishment_ledger` | `profile:suggest`   | Reads every accomplishment the reviewed profile supports, quoted or inferred, without entries that touch a never-say fact                    |
| `search_help`               | `journal`           | Searches Redakloop's user guide, in English or French, for how a feature works                                                               |
| `service_notice`            | none (public)       | Says whether planned maintenance is coming or under way, and until when changes are paused                                                   |

### The run card in ChatGPT and Claude

In an assistant that supports MCP Apps, such as ChatGPT or Claude,
`get_run_status` gives three finding counts. `finding_count` is every recorded
finding, `blocking_finding_count` those that block approval, and
`review_finding_count` the entries the review screen lists, where a quality
warning raised in several places counts once.

`get_run_status` and `get_review` also show a card: the run's state and
round and, from a review, the findings left to decide and what blocks
approval. While the run works, the card asks for `get_run_status` every 5
seconds, for at most 30 minutes, since the server cannot post into the chat
between turns. When the run stops working, it tells the assistant where the
run stands. The card is the `ui://redakloop/run-card.html` resource: one
self-contained page that loads nothing from another origin. **Open in
Redakloop** opens the app. Other hosts keep the text answer.

On a run waiting for approval, each finding has **Accept**, **Reject**,
**Defer** and, when it blocks, **Known gap** buttons. Reject and Known gap
ask for the candidate's reason first. A button calls `decide_findings`, so it
needs the `review:decide` scope, and redraws the review. The card never
approves: approval stays in Redakloop.

### The approval email

A run an assistant started can reach the approval step while nobody looks.
A signed-in member can turn on **Email when a run waits for approval** in
Settings, Notifications (`PUT /v1/me/approval-email`). The worker then sends one
email each time a run of their organisation reaches approval: the round and a
link, never the run's material. It is off by default and needs the
deployment's mail sender.

The link (`/#review=<runId>`) opens that run's review, after signing in when
needed. A member who cannot open the run lands on Home with a notice that names
the account in use and offers **Switch account**. It signs them out and keeps
the link for the next sign-in in that tab. The notice never says whether the
run exists.

Each email carries a one-click unsubscribe link and the `List-Unsubscribe`
headers mail clients show (RFC 8058). The link names the member and a random
secret kept on their settings row, and works without a sign-in:

- Opening it shows a page with one button, so a mail scanner changes nothing.
- The button, or the mail client's one-click `POST`, turns the email off at
  `POST /v1/approval-email/unsubscribe`. A link that matches no member answers 404.

### Live notices on the web screen

While a Redakloop tab is visible, the screen learns within about ten seconds
what an agent, the service or the person's other tabs and devices did to the
workspace's runs, without a reload.
It reads the activity feed every ten seconds, and at once when the tab
becomes visible again. A hidden tab reads nothing.

| What happened                                                       | Who acted | What the screen does                                  |
| ------------------------------------------------------------------- | --------- | ----------------------------------------------------- |
| A run started, a job added, material drafted                        | agent     | A notice with **Open**; Home's list is read again     |
| Findings decided, a draft edited, a revision, pause, resume or stop | agent     | A notice; the open review reloads when it is that run |
| A run reached approval                                              | service   | A notice with **Review now**; the open review reloads |
| A run ended on its budget or failed without recovering              | service   | A notice saying so; the open review reloads           |
| Any change made in another tab or device of the same account        | person    | No notice; Home's list is read again                  |
| A new run of the application whose review is on screen              | anyone    | The open review reloads and lists the new run         |

A change to the run whose review is on screen shows no notice: the review
reloads and shows it.

Notices stay until dismissed, at most four at a time, and many decisions on
one run read as one notice that counts them. Your own changes make no notice,
and they reload an open review only when they start a new run of its
application, so a tab never reloads under its own edits.

**Browser notifications in the background**, in Settings, Notifications, also sends
each notice to the operating system while the tab is hidden or the window is
not focused. It asks the browser's permission once, is kept in that browser
only, and is off by default. With it on, a hidden tab reads the feed once a
minute; a click on the notification brings the tab forward and opens the run.

The feed is `GET /v1/workspaces/{workspaceId}/activity?after=`: people only,
never an agent token. Without `after` it returns no events and the cursor to
ask from next. An event holds ids, the kind, `agent`, `service` or `person`
and the assistant's client id, never material. The API records the same
changes for an agent token and for the person's own session. Events are kept seven days and erased
with the record and the organisation.

```mermaid
sequenceDiagram
  participant Agent as Assistant (MCP)
  participant API
  participant Worker
  participant Feed as workspace_activity
  participant Tab as Open web tab
  Agent->>API: start_cv_run, decide_findings, ...
  Note over API: the person's other tabs record the same, as person
  API->>Feed: one event per successful change
  Worker->>Feed: run reached approval, budget or failed
  Tab->>API: GET activity?after=cursor (every 10 s while visible)
  API-->>Tab: new events and the next cursor
  Tab->>Tab: notice, Home list, open review
```

With the operator's credential, the server's owner token, the server also
offers `list_feedback` and `triage_feedback`: list members' notes by status and
link each to a GitHub issue ([Feedback](../features/feedback.md)). It never
offers them with an agent token or a member's sign-in, and the API refuses any
other credential.

During a read-only planned maintenance, Redakloop refuses changes with
`service_maintenance`, a refusal marked retryable. `service_notice` says
until when, so the agent tells the candidate instead of retrying.

`search_help` and the `draftloop://help/guide/en` (or `/fr`) resource hold
the same user guide a member reads from the Help button, so an agent can
answer how Redakloop works without guessing.

`add_job` refuses a job page address, because fetching a page needs the
candidate's approval in Redakloop. The job text is screened like an upload
when its requirements are extracted. Approving a draft, deciding findings,
exporting and every setting stay with the candidate in Redakloop. A token
without the scope a tool needs is refused with a message naming that scope,
its name on the token form, and where to create a new token.

`get_cv` reads only a CV the candidate exported. It returns the newest
Markdown export, or renders the same approved draft as Markdown when the CV
was exported only as Word or PDF; nothing is saved. When the CV was never
exported, the agent asks the candidate to export it in Redakloop; it never
exports or writes one itself.
The material route returns the cited facts too, so a `drafts:read` token can
read them by calling the API directly; the tools leave them out.

### Starting runs and drafts within a monthly spend cap

A token with `runs:start` can price a run, start a CV run on an
application's reviewed brief, and draft a cover letter or interview
questions. The candidate gives it a monthly spend limit in
US dollars when creating it; the token form and the API refuse one without
the other.

| Route                            | What an agent token may do                                                |
| -------------------------------- | ------------------------------------------------------------------------- |
| `GET runs/estimate`              | Price a run; the answer adds `agentSpend`: cap, spent, remaining, per run |
| `POST runs`                      | Start a run with `applicationId` and `opportunityBrief` only              |
| `POST applications/:id/material` | Draft a cover letter or interview questions on the default model          |

- **Reservation.** Each run reserves the workspace's per-run cost limit
  against the cap for the UTC month, before it is saved; each draft reserves
  its own cost cap, US$0.50 by default. Neither can cost more, so the cap is
  never passed.
- **Retries.** A retry with the same `Idempotency-Key` reserves nothing more,
  and a start the server refuses gives its reservation back.
- **Past the cap.** The start answers 429 `agent_spend_cap_reached` with the
  cap and what was spent. It works again next month, or with a new token.
- **Stays human.** The models, the career profile, the budget, approving the
  draft and deciding findings stay with the candidate in Redakloop.

The token list in Settings shows what each token used this month.
`start_cv_run` answers an `operation_id`, which it sends as the run route's
`Idempotency-Key`. An agent whose start answer was lost calls it again with
that `operation_id`: the API returns the first run and reserves nothing more.
A key reused for another application or brief version answers
`operation_changed`. A call without `operation_id` is a new start.

`init` never issues `runs:start`: the candidate sets the spend limit on the
token form.

`init` issues a token with `journal`, `applications:read` and `jobs:write`.
To choose others, name them with `--scope`, repeated; `drafts:read` is given
only when named. Its token always keeps `journal`, which the skill and hook it
writes need:

```text
redakloop-mcp init --host claude-code --hook --scope applications:read --scope drafts:read
```

## Commands

A host's command menu, such as Claude Code's `/` menu, lists skills and MCP
prompts, never tools. To use a tool without a command, ask in plain words, for
example "list my Redakloop applications". In Claude Code, `/mcp` lists every
tool the server offers.

| Task                     | Plugin skill              | MCP prompt, any host | What it does                                        |
| ------------------------ | ------------------------- | -------------------- | --------------------------------------------------- |
| List applications        | `/draftloop:applications` | `applications`       | Lists applications with status and latest run state |
| One application's status | `/redakloop:status`       | `application-status` | Says where one application stands and the next step |
| Tailor a CV              | `/redakloop:tailor-cv`    | none                 | Adds a pasted job and follows its CV run            |
| Start a CV run           | `/redakloop:start-run`    | none                 | Prices a run, asks to confirm, then starts it       |
| Log work                 | `/redakloop:log-work`     | `log-notable-work`   | Records notable merged work in the work journal     |

With the plugin installed, Claude Code also lists each MCP prompt, as
`/plugin:redakloop:redakloop:<prompt> (MCP)`.

## Serve the tools over HTTP

Some assistants connect to an MCP server by address instead of starting a
command. `redakloop-mcp serve-http` serves the same tools over Streamable HTTP:

```sh
DRAFT_LOOP_SERVER_URL=http://127.0.0.1:8080 redakloop-mcp serve-http
```

It prints `Redakloop MCP tools on http://127.0.0.1:8090/mcp`. The caller sends
its own agent token as `Authorization: Bearer`, and the server forwards it to
the API on each call. It keeps no token, no session and no candidate data.

| Setting                       | Default                 | What it sets                     |
| ----------------------------- | ----------------------- | -------------------------------- |
| `DRAFT_LOOP_SERVER_URL`       | `http://127.0.0.1:8080` | The Redakloop API the tools call |
| `DRAFT_LOOP_SERVER_WORKSPACE` | `owner`                 | The workspace the tools act in   |
| `DRAFT_LOOP_MCP_PORT`         | `8090`                  | The port it listens on           |
| `DRAFT_LOOP_MCP_HOST`         | `127.0.0.1`             | The address it binds             |

A request without a credential answers `401`, and `GET /healthz` answers
`200`. It speaks plain `http` on this computer only: to reach it from another
machine, put a TLS proxy in front of it.

### With OAuth sign-in

On a server in sign-in mode, set both addresses and the server asks
assistants to sign the person in instead of taking an agent token:

| Setting                     | What it sets                                                    |
| --------------------------- | --------------------------------------------------------------- |
| `DRAFT_LOOP_MCP_PUBLIC_URL` | This server's `https` address as people enter it, ending `/mcp` |
| `DRAFT_LOOP_OIDC_ISSUER`    | The identity provider's issuer, the same one the API trusts     |

```mermaid
sequenceDiagram
  participant A as Assistant
  participant M as MCP server
  participant I as Identity provider
  participant D as Redakloop API
  A->>M: POST /mcp without a token
  M-->>A: 401 with the metadata address and default scopes
  A->>M: GET /.well-known/oauth-protected-resource
  A->>I: Sign the person in (PKCE), who grants scopes
  A->>M: POST /mcp with the access token
  M->>M: Check the token's issuer, audience and expiry
  M->>D: GET /v1/workspaces with that token
  M->>D: The tool's call, in the person's workspace
```

- **Default scopes.** The server asks for `journal`, `applications:read` and
  `jobs:write`. `drafts:read`, `runs:start`, `evidence:write`,
  `profile:suggest`, `review:read` and `review:decide` are granted only when
  the person adds them.
- **Runs and drafts.** With `runs:start`, the assistant starts them within
  [the connection's spend cap](#the-connections-spend-cap): $5 a month by
  default, which the person changes or removes in Settings > Agents.
- **Workspace.** The tools act in the signed-in person's workspace. A person
  who reaches several gets the first by id; choosing one is not built.
- **Token check.** Before any tool runs, the server checks the token itself:
  signed by the issuer's keys, this server's `DRAFT_LOOP_MCP_PUBLIC_URL` among
  its audiences, and current. A token issued for anything else never reaches
  the API. If the issuer's keys can't be fetched, it answers `503`.
- **A missing scope.** A tool call the connection holds no scope for answers
  `403` with `error="insufficient_scope"`, before it runs. The challenge's
  `scope` lists the scopes already granted plus the missing one, so the
  assistant can ask the person to grant it and retry. Each tool's scope is in
  `apps/mcp/src/tool-scopes.ts`; the API still checks every call.
- **A dead token** answers `401` with `invalid_token`, so the assistant
  refreshes it. An account without a workspace answers `403`.
- **Image.** `apps/mcp/Dockerfile` builds the server for a deployment. It
  listens on port 8080 on every interface and needs `DRAFT_LOOP_SERVER_URL`,
  the API's public address, beside the two settings above.
- **Identity provider.** It needs one confidential client per assistant with
  that assistant's redirect address, PKCE with S256, refresh tokens, two
  audiences on the token (the API's and the `DRAFT_LOOP_MCP_PUBLIC_URL`) and
  the `draftloop:` scopes as optional client scopes. In Keycloak, give each
  assistant client an audience mapper for each address.

## How the candidate reviews

Each pending note shows its title, period, project, technologies, role,
summary, screening result and the agent that filed it, by its token's name.
Its links are folded behind a count. Approve is preselected. The candidate can:

- **Approve** it into a knowledge base. It becomes a Markdown source of the
  `work-journal` evidence kind, so runs can cite it like any other source. Its
  facts also [join the career profile](#what-an-approved-note-adds-to-the-profile).
- **Edit** any field first. The edit is checked and screened again.
- **Merge** it with a likely duplicate shown beside it. Links and technologies
  are combined, the period is widened and one summary is kept.
- **Discard** it. A discarded note's text is forgotten after 30 days, and the
  same work is not recorded again.

A pending note's review link, `/#work-journal`, opens this panel, and the
workspace home shows how many notes wait. The same review runs from the CLI
with `draft-loop work-journal`; see the
[self-hosted server](../operations/self-hosted.md#work-journal) guide.

On the hosted service, signed-in accounts get the same panel and switch, with
two more checks:

- **Consent.** Turning "Accept notes from agents" on and keeping a note need
  the record's `material-storage` consent; without it they answer `409`
  `storage_consent_required`.
- **Same record.** A note is approved only into a knowledge base the same
  record owns; another base answers `404` `knowledge_base_not_found`.

### What an approved note adds to the profile

On approval, the note's facts enter the newest career profile, with no model
call. They join the project with the same name or GitHub address, or start one.
A reviewed profile stays reviewed.

| Work                                                 | What the note adds                             |
| ---------------------------------------------------- | ---------------------------------------------- |
| Shipped, in a [repository that is read][repo-facts]  | The person's part with the summary, and results |
| Anything else                                        | The same, and the technologies                 |

- **Work that did not ship** keeps its limit in the fact, such as
  "diagnosed, not shipped".
- **A result with another figure** than the profile's is left out. The Work
  journal shows both after the approval, and the approved note still holds it.
- **Sensitivity.** A `never-share` note adds nothing, nor does a `sensitive` one
  unless the workspace allows sensitive material. A private or unknown project's
  name is never added.
- **When nothing is added**, because there is no profile yet or it could not be
  saved, the note is still approved evidence. The next reading of the documents
  takes it in.
- **Project cards** add no facts; they stay sources.

[repo-facts]: ../features/repository-facts.md

## Work from Workprint

[Workprint](https://github.com/akoita/workprint) keeps a person's reviewed
record of work done with agents. Its units reach the work journal as pending
notes in two ways: Workprint pushes them with `workprint share`, or Redakloop
pulls the units a Workprint **grant** covers. Either way the candidate
reviews each note here before it becomes evidence.

```mermaid
sequenceDiagram
  participant P as Person
  participant W as workprint serve (loopback)
  participant C as draft-loop CLI
  participant A as Redakloop API
  P->>W: workprint grant add redakloop (token shown once)
  P->>C: work-journal import-workprint
  C->>W: GET /v1/units with the grant token
  W-->>C: kept units in the grant's scope
  C->>A: POST work-journal/notes, dedupe_key workprint:<unit id>
  A-->>C: pending, duplicate or previously_discarded
```

**Pull with the CLI.** Start `workprint serve`, put the grant token in
`WORKPRINT_GRANT_TOKEN`, then run the import with the usual server token:

```text
export WORKPRINT_GRANT_TOKEN=<token from workprint grant add>
draft-loop work-journal import-workprint --dry-run
draft-loop work-journal import-workprint
```

- **Expected result:** one line per unit (`filed, waits for your review`,
  `already in the journal` or `refused`), the units skipped with a reason, and
  a count. `--dry-run` prints the notes and sends nothing.
- **Options:** `--workprint-url` (default `http://127.0.0.1:7319`) takes a
  loopback address only; `--workprint-token-file` reads the token from a file.
  The token is never printed or stored.
- **Mapping:** the same as `workprint share`: role `directed`, visibility
  `unknown`, category `other`, the unit's outcome, `verified_by` from its first
  checking proof, a pull request given as a full https address as a link, and
  `dedupe_key` `workprint:<unit id>`. A unit already pushed or pulled
  answers `duplicate`.
- **Skipped units:** only kept or edited units with a clean redaction scan map.
  A unit the journal would refuse (short title or summary, no skill, no proof
  for unshipped work) is skipped with what to fix in Workprint's review.

**When it fails:**

| Message                                        | Fix                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| `could not be reached`                         | Start `workprint serve`, or pass its address with `--workprint-url`            |
| `refused the grant token (401)`                | The token is wrong or revoked: `workprint grant add redakloop` makes a new one |
| `must be Workprint's read API on this machine` | Use a loopback address; Workprint has no hosted relay                          |

The hosted service cannot pull: Workprint's read API answers on the person's
machine only. Every read appears in `workprint grant log`, and
`workprint grant revoke` ends the grant at once.

**Bridge with an agent.** An agent connected to both Workprint's MCP server
(`workprint mcp`, tools `describe_grant` and `list_work_units`) and
`redakloop-mcp` can read the units and file each with `record_work`, using
the mapping above and its `dedupe_key`.

## On the hosted service: an assistant's sign-in

A candidate's own guide is [Connect Redakloop to your assistant](connect-an-assistant.md).

Besides a member's [agent token](#set-it-up), an assistant can sign the
person in through the identity provider and hold an access token issued to
its own client. The API treats that token as an **agent grant**:

- **Same routes.** The grant acts as the signed-in member, on the routes the
  agent scopes admit and no other. A decision, a setting or sign-up answers
  `403`.
- **Scopes.** The token's `scope` claim carries each granted scope as
  `draftloop:<scope>`, such as `draftloop:applications:read`. A token of any
  client other than the web screen's is a grant, even with no scope.
- **Spending needs a cap.** A grant with `runs:start` starts a run or a draft
  only within the monthly cap that assistant has in the workspace. After the
  person removes the cap it answers `429`, like a token past its cap.

### The connection's spend cap

The first time an assistant asks to spend in a workspace, its connection
gets a $5 monthly cap, so it works at once within a small limit. The person
changes the cap in **Settings > Agents**, on the assistant's row of
**Connected agents**. After the person removes it, the assistant is refused
and stays listed there without a cap, and never gets the default again. One
cap holds for one workspace and one assistant client.

The screen calls these routes from the person's own sign-in; an assistant
never reaches them.

| Route                                                      | What it does                                          |
| ---------------------------------------------------------- | ----------------------------------------------------- |
| `GET /v1/workspaces/{id}/agent-connections`                | Lists each cap and what it reserved this month        |
| `PUT /v1/workspaces/{id}/agent-connections`                | Sets or changes a cap: `client_id`, `monthly_cap_usd` |
| `DELETE /v1/workspaces/{id}/agent-connections?client_id=…` | Removes a cap; the connection stops spending          |

Each start reserves its worst case against the cap, as an
[agent token's](#starting-runs-and-drafts-within-a-monthly-spend-cap) does: a
run reserves the workspace's per-run cost limit and a draft its cost cap. The organisation's plan and credits still
apply to each run. A server that keeps no caps refuses every grant's start
with `403`.

The assistant gets that token through the
[remote server's OAuth sign-in](#with-oauth-sign-in). A grant also lists the
ids of the workspaces its member reaches, and nothing else outside a workspace.

## Privacy lines

- **Duplicates.** The same pull request in the same repository, or the same
  title in the same project, is recorded once. A note about the same project
  over overlapping dates that shares a link or nearly the same title is
  recorded and shown as a likely duplicate. Shared technologies alone do not
  count, since one project's notes share its stack.
- **Screening.** Each note is screened for instructions to a model, like an
  upload. A held note cannot be approved until an edit screens clear.
- **Default tiers.** An approved note from a public project is `normal`, and
  one from a private or unknown project is `sensitive`. The candidate can
  choose another tier at approval.
- **Repositories and links.** For a private or unknown project, the note's
  repository and links are `never-share`, so they never reach a model
  provider while the work itself stays usable.
- **What the agent sees.** Everything a tool returns reaches the agent's model
  provider, so `list_work` returns only titles, dates, technologies and
  status.
- **Limits.** The server takes up to 60 notes an hour per workspace and keeps
  up to 500 pending notes.
