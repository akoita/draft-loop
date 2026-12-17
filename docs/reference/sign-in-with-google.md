# Sign in with Google

This page is for a Redakloop member who wants to sign in with their Google
account instead of a password. It says what happens, what Redakloop receives
and how to stop.

**Status:** being set up on staging. Production follows once the test passes.

## How it works

```mermaid
flowchart LR
  page[Redakloop sign-in page] --> btn[Continue with Google]
  btn --> google[Choose your account on Google's page]
  google --> match{Redakloop account?}
  match -->|already linked| in[Signed in]
  match -->|same email| link[Sign in once with your password to link] --> in
  match -->|none| invite[Beta invite needed]
```

1. On the Redakloop sign-in page, choose **Continue with Google**.
2. Choose your Google account on Google's page. It names Redakloop and what
   Redakloop receives.
3. The first time, if your Redakloop account uses the same email address, sign
   in once with your Redakloop password. That links the two accounts; later
   sign-ins need only Google.

A person without a Redakloop account still needs a beta invite. Signing in
with Google does not create one.

## What Redakloop receives

| From Google               | Used for                       |
| ------------------------- | ------------------------------ |
| An account identifier     | Finding your account next time |
| Your email address        | Matching an existing account   |
| Your name, if you set one | Your profile                   |

Redakloop asks for nothing else: no Gmail, Drive, contacts or calendar. Google
learns that you signed in to Redakloop, under its own privacy policy.

## Stop using it

Sign in with your password or passkey instead; both keep working. To remove
the link, remove Redakloop under **Third-party apps & services** in your
Google Account.

## For operators

Keycloak treats Google as one identity provider, `google`, with Keycloak's
built-in Google provider. The button follows
[Google's branding rules](https://developers.google.com/identity/branding-guidelines):
the standard full-colour G, light or dark, never recoloured.
