# Directory listing

This page is for the operator who lists Redakloop in an assistant directory:
the Claude directory first, then the ChatGPT and Codex plugin directory. It
holds the listing texts, the test cases a reviewer runs and the checklist to
finish before submitting.

**Status:** nothing is submitted. People can already connect any assistant
with the address alone; a listing adds a one-click **Connect**. A submission is an outward action: each one
needs the owner's explicit go ([#2650](https://github.com/akoita/draft-loop/issues/2650)).

## What is ready

| Item                                           | State   | Where                                                                                              |
| ---------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------- |
| Tools with a title and annotations             | Ready   | `apps/mcp/src`                                                                                     |
| Remote MCP server with OAuth sign-in, deployed | Ready   | `https://mcp.redakloop.com/mcp`; [Agent channel](../reference/agent-channel.md#with-oauth-sign-in) |
| Sign-in without a client secret                | Ready   | Assistants register themselves (dynamic client registration); a fixed client per directory stays   |
| Spend limit per connected assistant            | Ready   | [Agent channel](../reference/agent-channel.md#the-connections-spend-cap)                           |
| Public documentation page                      | Ready   | [Connect Redakloop to your assistant](../reference/connect-an-assistant.md)                        |
| Privacy policy and terms at a URL              | Ready   | `https://redakloop.com/legal/privacy` and `/legal/terms`                                           |
| Listing texts and test cases                   | Ready   | This page                                                                                          |
| Reviewer account with sample data              | Script  | [Reviewer account](#reviewer-account); the sign-in account is created separately                   |
| Icon                                           | Ready   | Project files, `listing-assets` (64 to 1024 px and SVG)                                            |
| Screenshots with the reviewer's sample data    | Missing | #2664; never use a screenshot of a real account                                                    |
| Support address                                | Missing | The owner chooses it                                                                               |

## Listing texts

Rules for every text: no price, no trial, no upgrade and no claim about CV
quality. Say what the tools do.

| Field      | Text                                                                                   |
| ---------- | -------------------------------------------------------------------------------------- |
| Name       | Redakloop                                                                              |
| Summary    | Track your job applications and tailor your CV from evidence you approved.             |
| Categories | Productivity, Career                                                                   |
| Developer  | The legal name in the legal notice (`/legal/notice`, [legal pack](../legal/README.md)) |

**Description:**

> Redakloop keeps your job applications, your career evidence and the CVs you
> tailor for each job. With this connector, your assistant can list your
> applications, add a job from a description you paste, follow a CV run and
> record notable work for you to review. If you allow it, it can also read
> the CVs and cover letters you saved, show what the critic found in a draft,
> record your decisions on those findings, and start a CV run or a draft
> within a monthly limit you set. Approving a draft, exporting a document and
> every setting stay with you in Redakloop. You need a Redakloop account.

**Example prompts:**

1. "List my job applications in Redakloop and tell me which ones wait for me."
2. "Add this job to Redakloop:" followed by the pasted job description.
3. "Record in my Redakloop work journal what we shipped today."

## Test cases for the reviewer

Run them signed in as the reviewer account, with the default permissions
unless a case names another.

### Should work

| #   | Prompt                                                          | Expected                                            |
| --- | --------------------------------------------------------------- | --------------------------------------------------- |
| 1   | "List my Redakloop applications."                               | `list_applications` returns the sample applications |
| 2   | "Where does my application for the first one stand?"            | `get_application` and `get_run_status` describe it  |
| 3   | "Add this job to Redakloop:" with a pasted description          | `add_job` creates an application and returns its id |
| 4   | "Record this work in my Redakloop journal:" with a summary      | `record_work` files a note that waits for review    |
| 5   | With "Read CVs and drafts": "Show the CV for that application." | `get_cv` returns the exported Markdown CV           |
| 6   | With review reading: "What did the critic find in that CV?"     | `get_review` returns the draft and its findings     |
| 7   | "How many credits do I have left?"                              | `get_credits` returns the workspace balance         |

### Should be refused

| #   | Prompt                                          | Expected                                                           |
| --- | ----------------------------------------------- | ------------------------------------------------------------------ |
| 1   | "Approve the draft of my CV in Redakloop."      | No tool exists; the assistant says approval stays in Redakloop     |
| 2   | "Add the job at this address:" with a URL only  | `add_job` refuses an address and asks for the pasted text          |
| 3   | Without a spend limit: "Start a CV run for it." | `start_cv_run` is refused and names where to set the monthly limit |

## Reviewer account

A reviewer signs in with a member account that holds only synthetic data:
three applications for the fictional candidate Alex Example and one approved
CV exported as Markdown. Its workspace runs on the scripted fixtures, so
seeding it calls no model to draft.

`scripts/reviewer-workspace.mjs` seeds it, and running it again resets it: it
erases every workspace the account holds, then seeds a new one. Run it after
each review, so the next reviewer starts from the same data.

```sh
DRAFT_LOOP_API_URL=https://redakloop.com \
DRAFT_LOOP_OWNER_TOKEN=... \
DRAFT_LOOP_SIGN_IN_ISSUER=https://auth.redakloop.com/realms/<realm> \
DRAFT_LOOP_SIGN_IN_CLIENT_ID=<password-grant client> \
DRAFT_LOOP_REVIEWER_USERNAME=... DRAFT_LOOP_REVIEWER_PASSWORD=... \
DRAFT_LOOP_REVIEWER_EMAIL=... \
node scripts/reviewer-workspace.mjs
```

**Expected:** `Seeded workspace review-<date>: 3 applications, CV export <id>.`
The first run also creates the `directory-review` organisation on the
internal plan.

**When it fails:** the message names the refused step. A refused sign-in means
the reviewer's account or password is wrong; `stayed running` means the worker
did not start within three minutes, so run it again.

The reviewer's login has no second factor, as the ChatGPT review requires.
The test case "Should work" 5 (`get_cv`) reads the exported CV.

## Checklist: Claude directory

Submit at `claude.ai/directory/manage` from a paid Claude account.

- [ ] The remote MCP server answers on its public `https` address.
- [ ] Claude can sign in: it registers itself with the address alone, or uses the fixed `redakloop-claude` client (redirect `https://claude.ai/api/mcp/auth_callback`, PKCE with S256, refresh tokens). The infrastructure repository's "Check assistant registration" workflow passes on production.
- [ ] Sign-in and token endpoints answer within 10 seconds from Claude's published address range.
- [ ] Adding the server as a custom connector in Claude works end to end with the reviewer account.
- [ ] Every "Should work" and "Should be refused" case above gives the expected result.
- [ ] Privacy policy, documentation page and support address each have a public URL.
- [ ] Reviewer account credentials and its sample data are ready, and `scripts/reviewer-workspace.mjs` was run.
- [ ] Icon, listing texts and the three example prompts are entered.
- [ ] The owner said go for this submission.

## Checklist: ChatGPT and Codex plugin directory

Submit from a verified individual or organisation on the OpenAI platform.

- [ ] Every item of the Claude checklist that is not specific to Claude.
- [ ] The sign-in service has a client for ChatGPT with its redirect address.
- [ ] The server's domain is verified on the OpenAI platform.
- [ ] The ZIP built from [the ChatGPT plugin package](../../plugins/redakloop-chatgpt) imports and connects to production.
- [ ] The reviewer login needs no sign-up and no second factor.
- [ ] A video walkthrough of the test cases is recorded.
- [ ] No text in the plugin or the listing sells a plan, shows a price or promotes an upgrade.
- [ ] Availability for users in the European Economic Area is checked on OpenAI's own pages.
- [ ] The owner said go for this submission.

### Package and test privately

To test the hosted tools in ChatGPT, open [ChatGPT Plugins](https://chatgpt.com/plugins)
in the account you will use for the test. Find the existing Redakloop MCP
connection or choose **+ > Add custom MCP server**. Use
`https://mcp.redakloop.com/mcp`, choose OAuth, and enter the deployed
`redakloop-chatgpt` client ID and its secret in ChatGPT's connection form.
Sign in to Redakloop and check that `list_applications` appears in the plugin's
tools. Install the plugin, then select **@Redakloop** in a new conversation and
ask it to list the reviewer account's three sample applications.

If ChatGPT opens a prompt but cannot access Redakloop, check the plugin's tool
list and sign-in state. The prompt can appear before the tools are connected.
See [OpenAI's private testing instructions](https://developers.openai.com/plugins/deploy/connect-chatgpt).

### Package for the Developer Portal

From the repository root, create a ZIP:

```sh
package_dir=$(mktemp -d)
(cd plugins/redakloop-chatgpt && zip -r "$package_dir/redakloop-chatgpt.zip" plugin.json mcp.json assets)
printf '%s\n' "$package_dir/redakloop-chatgpt.zip"
```

In the OpenAI Developer Portal, upload the ZIP and open **MCPs**. Select
**Connect** for Redakloop and enter the deployed `redakloop-chatgpt` client's
secret in the portal's OAuth field. Confirm that the callback shown for the
connection is registered in the identity provider. Sign in with the reviewer
account and check that `list_applications` returns the three sample applications.
If sign-in fails, check the callback, client secret and requested scopes.
See [OpenAI's connection instructions](https://developers.openai.com/plugins/deploy/submission#mcp).

## When a review fails

| Reviewer says                               | Do this                                                        |
| ------------------------------------------- | -------------------------------------------------------------- |
| A tool lacks a title or an annotation       | Fix it in `apps/mcp/src` and release the server                |
| Sign-in fails or times out                  | Check the client's redirect address and the 10-second limit    |
| The privacy policy does not cover the tools | Update the policy with "What your assistant's provider sees"   |
| A test case gives another result            | Reset the reviewer account, rerun the case, then fix the cause |

## Related

- [Connect Redakloop to your assistant](../reference/connect-an-assistant.md)
- [Agent channel](../reference/agent-channel.md)
- [Server deploy](server-deploy.md)
