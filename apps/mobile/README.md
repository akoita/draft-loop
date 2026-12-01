# Redakloop phone app

The Android and iOS client of a Redakloop server, built with Expo (React Native). It is an HTTP
client of the API over `packages/client-core`, like the web app. This page is for a developer who
wants to run it or change it.

A member signs in with their Redakloop account, stays signed in across restarts, and sees their
applications read-only: the same names, statuses, order and folders as the web's Home. Pull down
to refresh.

## How it fits in the repository

```mermaid
flowchart LR
  subgraph Main["Main workspace (pnpm, Babel 8)"]
    core["packages/client-core"]
    web["apps/web"]
  end
  subgraph Phone["apps/mobile (own pnpm project, Babel 7)"]
    app["Expo Router screens"]
  end
  web --> core
  app -- "link:../../packages/client-core" --> core
```

- The phone app is **its own pnpm project** with its own `pnpm-lock.yaml`. Expo needs Babel 7
  and the React Native toolchain, which the main workspace's hoisted Babel 8 would break.
- It links `packages/client-core` from the main workspace. The main install provides that
  package's own dependencies, so install both.
- Metro watches `packages/` (`metro.config.js`); Jest maps `@draft-loop/client-core/*` to its
  sources (`package.json`, `jest`). Both resolve the client core's `./name.js` imports to its
  TypeScript files, and both load one `@lingui/core`, the app's, so one locale is active.
- Strings go through Lingui's `t` macro (`babel.config.js`), with the web's catalogs in
  `packages/client-core/src/locales`. `pnpm i18n:extract` at the root collects the app's strings
  too; translate new ones in `fr/messages.po`.
- It uses the same React version as the web (19.3.1).

## Prerequisites

- Node 24.22.1 and pnpm 10.18.3, as for the rest of the repository.
- For a device run: the Expo Go app on an Android phone, or an Android emulator.

## Install

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --dir apps/mobile install --frozen-lockfile
```

## Sign-in

```mermaid
sequenceDiagram
  participant App as Phone app
  participant API as Redakloop API
  participant Browser as System browser
  participant IdP as Identity provider
  App->>API: GET /v1/auth/config (issuer)
  App->>Browser: Provider's sign-in page (code flow, PKCE S256)
  Browser->>IdP: Person signs in
  IdP-->>App: com.redakloop.app:/sign-in?code=…&state=…
  App->>IdP: Code and verifier for tokens
  App->>App: Tokens in secure storage
```

- The app signs in as the public client `draft-loop-mobile`, in the system browser, never in a
  web view (RFC 8252). The provider returns only to `com.redakloop.app:/sign-in`.
- Tokens live in the phone's secure storage (Android Keystore, iOS Keychain) and are refreshed
  before they expire. Sign-out deletes them and revokes the refresh token at the provider.
- The session logic is the web's, from `packages/client-core/src/oidc-session.ts`. No token or
  provider address is logged.
- The app treats the sign-in as the member's own, like the web screen. It cannot create an
  account: a new member accepts their invite on the web first.

## Run it

The build reads the server's address from `EXPO_PUBLIC_API_URL`:

```sh
EXPO_PUBLIC_API_URL=https://your-server.example pnpm --dir apps/mobile start
```

Press `a` to open the Android emulator. If the phone cannot reach your computer, add `--tunnel`.

Expo Go can show the screens but cannot finish a sign-in: the provider returns to the app's own
scheme, which only a build of this app claims. Sign in from an internal build (below). Without
`EXPO_PUBLIC_API_URL`, the app says the server offers no phone sign-in.

## Build an internal Android app

An internal build is an APK that installs on your own phones, outside Google Play. Expo's build
service (EAS, free tier) makes it from the `internal` profile in `eas.json`.

One-time setup, with your Expo account:

```sh
cd apps/mobile
npx --yes eas-cli@27.10.0 login
npx --yes eas-cli@27.10.0 init
npx --yes eas-cli@27.10.0 env:create --environment preview \
  --name EXPO_PUBLIC_API_URL --value https://your-staging-server.example --visibility plaintext
```

`init` links the app to an Expo project and writes its id into `app.json`: commit that change.
The server address stays in Expo's environment, not in this repository.

Each build:

```sh
pnpm --dir apps/mobile build:android:internal
```

The command prints a link and a QR code when the build is done, usually in 10 to 20 minutes.
Open it on the phone, allow the install from that source, then sign in with your staging
account. If the build fails, its log is on the build's page at expo.dev.

## Check it

```sh
pnpm --dir apps/mobile typecheck
pnpm --dir apps/mobile test
```

The **Phone app** CI job runs both when `apps/mobile` or a package it links changes. CI builds no
native app.

## Rules

- No domain logic here: shared logic belongs in `packages/client-core`.
- Never import engine, storage, provider or server packages (`AGENTS.md`, Architecture
  boundaries).
- Pin dependencies exactly, at versions at least two weeks old, and keep them on the Expo SDK's
  bundled versions.
