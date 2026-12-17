# The hosted service's Keycloak image

For whoever deploys or changes sign-in. The image is stock Keycloak with its
build options baked in, Redakloop's theme, `draftloop`, in
`themes/draftloop`, and one provider, `providers/idp-hint`. It holds no
realm, secret or setting.

## What the theme changes

| Part  | Page or email                            | What a person sees                                                                                                 |
| ----- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Email | Execute-actions (`UPDATE_PASSWORD` only) | "Your Redakloop beta invite" with one **Create your account** button                                               |
| Login | Confirmation before the form             | "Create your Redakloop account" and **Choose my password**                                                         |
| Login | Password form                            | "Choose your password"                                                                                             |
| Login | After the password                       | "Your password is set" and **Continue to Redakloop**                                                               |
| Login | Sign-in                                  | "Sign in to Redakloop", buttons and links in Redakloop's teal                                                      |
| Login | Sign-in, identity providers              | **Continue with Claude** in Anthropic's own button, light or dark; "Join the waitlist" link to `REDAKLOOP_WEB_URL` |
| Login | Sign-in, identity providers              | **Continue with Google** in Google's own button, light or dark                                                     |

Every other email and page keeps Keycloak's words. Each text exists in
English and French, in `messages/messages_<locale>.properties`.

```mermaid
flowchart LR
  A[API creates the sign-in] --> B[Invite email]
  B --> C[Create your Redakloop account]
  C --> D[Choose your password]
  D --> E[Your password is set]
  E --> F[Redakloop screen, #welcome]
  F --> G[Sign in, then accept the terms]
```

## Turn it on

The realm uses the theme once its `loginTheme` and `emailTheme` are
`draftloop`. The deployment sets them with the other realm settings, after
the image that holds the theme is running: a realm naming a theme the server
lacks sends no themed mail.

## Check a change locally

1. Build the image from the repository root:
   `docker build -f deploy/keycloak/Dockerfile -t draft-loop-keycloak .`
2. Run it in development mode:
   `docker run --rm -p 8080:8080 -e KC_DB=dev-file -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin draft-loop-keycloak start-dev`
3. In a test realm, set both themes to `draftloop` and an SMTP catcher such as
   Mailpit, create a user, and send
   `PUT /admin/realms/<realm>/users/<id>/execute-actions-email` with
   `["UPDATE_PASSWORD"]`.

The email arrives in the catcher; its link walks the three pages above. A
page that still shows Keycloak's words means the realm does not name the
theme, or the browser's language is neither English nor French.

## Sign in with Claude: the `idp_hint` provider

When a person connects our connector in Claude and picks **Continue with
Claude**, Claude adds `idp_hint=claude` to the authorization request
([Anthropic's guide](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-from-your-connector)).
Keycloak reads only its own `kc_idp_hint`, so the provider
`redakloop-idp-hint` ("Redakloop idp_hint redirector" in the flow editor)
reads Claude's parameter instead.

| Request                                | What happens                              |
| -------------------------------------- | ----------------------------------------- |
| `idp_hint` names an allowed provider   | Straight to that provider, once           |
| Same request back at the sign-in page  | The sign-in page, so a cancel never loops |
| No hint, or a provider not on the list | The sign-in page                          |
| Provider missing or disabled           | The sign-in page                          |

The allowed list is the authenticator's **Allowed providers** setting,
`claude` by default. The realm settings put the step in the browser flow,
after the session cookie and before the sign-in form, and add the `claude`
identity provider only where its secret exists.

The image build runs the provider's tests. To run them alone:
`mvn -f deploy/keycloak/providers/idp-hint/pom.xml package` (Java 21).
