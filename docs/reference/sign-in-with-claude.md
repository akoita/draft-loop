# Sign in with Claude

This page is for a Redakloop member who wants to sign in with their Claude
account instead of a password. It says what happens, what Redakloop receives
and how to stop.

**Status:** on staging, being tested. Production follows once the test passes.

## How it works

```mermaid
flowchart LR
  page[Redakloop sign-in page] --> btn[Continue with Claude]
  conn[Adding Redakloop in Claude] --> btn
  btn --> claude[Approve on Claude's page]
  claude --> match{Redakloop account?}
  match -->|already linked| in[Signed in]
  match -->|same email| link[Sign in once with your password to link] --> in
  match -->|none| invite[Beta invite needed]
```

1. On the Redakloop sign-in page, choose **Continue with Claude**. When you
   add Redakloop as a connector in Claude, Claude can offer the same button.
2. Approve on Claude's page. It names Redakloop and what Redakloop receives.
3. The first time, if your Redakloop account uses the same email address, sign
   in once with your Redakloop password. That links the two accounts; later
   sign-ins need only Claude.

A person without a Redakloop account still needs a beta invite. Signing in
with Claude does not create one: the next screen offers **Join the waitlist**
with the email address of the Claude account, so joining takes one click.

## What Redakloop receives

| From Claude               | Used for                       |
| ------------------------- | ------------------------------ |
| An account identifier     | Finding your account next time |
| Your email address        | Matching an existing account   |
| Your name, if you set one | Your profile                   |

Redakloop receives nothing from your Claude conversations, and no Claude
credits or plan usage. Anthropic learns that you signed in to Redakloop, under
its own privacy policy.

## Stop using it

Sign in with your password or passkey instead; both keep working. To remove
the link, end the Redakloop connection in your Claude account's settings.

## For operators

Keycloak treats Claude as one identity provider, `claude`. The image's
`redakloop-idp-hint` step answers the connector's `idp_hint=claude`
([deploy/keycloak](../../deploy/keycloak/README.md#sign-in-with-claude-the-idp_hint-provider)).
The button follows
[Anthropic's button rules](https://platform.claude.com/docs/en/manage-claude/oauth-apps/buttons);
only its size and its light or dark variant may change.
