# Redakloop phone app

The Android and iOS client of a Redakloop server, built with Expo (React Native). It is an HTTP
client of the API over `packages/client-core`, like the web app. This page is for a developer who
wants to run it or change it.

Today it shows a placeholder home screen. Sign-in (#3359) and the applications list (#3360)
come next.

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
  sources (`package.json`, `jest`).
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

## Run it

```sh
pnpm --dir apps/mobile start
```

Scan the QR code with Expo Go, or press `a` to open the Android emulator. If the phone cannot
reach your computer, run `pnpm --dir apps/mobile start --tunnel`.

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
