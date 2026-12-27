# Add a shared screen

This guide is for a developer or coding agent adding or changing a screen in
`packages/ui`. The web and the desktop client show the same screens. A screen
reaches its host only through the typed functions it is given, so it runs in a
browser and never imports Electron, Node built-ins, provider SDKs or server packages.

## Where the pieces go

```mermaid
flowchart LR
  screen["packages/ui<br/>screen component"] --> caps["packages/ui<br/>FEATURE-capabilities.ts<br/>types only"]
  web["apps/web/src/FEATURE-host.ts<br/>typed API calls"] -->|implements| caps
  web --> api["HTTP API route"]
  state["packages/review-state<br/>host-side view models"] -.-> screen
```

## Steps

1. **Contract.** Put the types the screen shows in
   `packages/ui/src/<feature>-contract.ts`.
2. **Capabilities.** Name what the screen can do as an interface of typed
   functions in `<feature>-capabilities.ts`, and add it as an optional member
   of `HostSetupPort` in `native.ts`. A host without it shows no controls;
   `application-folder-capabilities.ts` is the model.
3. **Screen.** Write the component and a separate `<feature>-model.ts` for
   logic you can test without rendering. Give it one primary action for the
   current step, and check there what a person types. The API route checks
   everything else.
4. **Web host.** Build the interface in `apps/web/src/<feature>-host.ts` with
   the generated API client, and add it to `host-port.ts`. Wrap each function
   in `call("<feature>.<action>", …)`, which turns a refusal into words and
   tells the shell about it. `application-folder-host.ts` is the model, and
   `hostOver` in `host-test-support.ts` tests it. The desktop client shows the
   server's web screen, so it needs no change.

   Applications, opportunities, the career profile, career evidence, models
   and the review still go through named commands in `bridge.ts` and
   `http-bridge.ts`. Add no new command there.
5. **Run review.** A view model for the run review screens belongs in
   `packages/review-state`, which fills it on the server side for the
   hosted API.

## Say what to do next

A screen never works out "what next" on its own. Guidance text (the Getting
started list, hint lines, status chips, help) reads `nextStep` in
`packages/ui/src/next-step.ts`, which follows the application the person worked
on last.

- A new record state gets a stage in `nextStep` and a row in the table test in
  `next-step.test.tsx` first.
- A new guidance surface adds its own check to that table, so every surface
  reads each state the same way.

What one run offers once it stops moving comes from `runEnding` in
`packages/domain/src/run-ending.ts` (the review screen reads it through
`reviewRunEnding`). It names the ending, one main action, the other choices and
the cost of each: free, the run's own budget, or paid. A new run state or
action gets a row in `run-ending.test.ts`, whose no-dead-end test checks that
every ending offers a way to an approvable CV or a priced new review.

## Decide for the person on the simple path

On Guided and the simple view, Redakloop takes every decision that is
technical, has a safe default, or can be undone later. Show everything takes
none of them.

- Look the decision up in `simplePathDecisions`
  (`packages/ui/src/simple-path.ts`) and ask `redakloopDecides(mode, key)`. A
  new decision gets a row there and a case in `simple-path.test.tsx` first.
- Never take spending, a first send of data to a model, confirming facts,
  disputed claims or approval for the person. Those rows are `user`.
- Say what was chosen with `ChosenForYou`: one line of choices and a Change
  link that opens the detailed controls in place.
- Send the choice to the API in the request itself. The API never reads the
  display mode, so agents and Show everything behave the same.

## Advanced options

A card shows the basic path only. Its technical choices go in one
`AdvancedOptions` section (`packages/ui/src/advanced-options.tsx`), the last
element of the card and folded by default.

- Never put a step the basic path needs inside it.
- Pass `note` when a choice inside is not the default, so the folded line says
  so.
- Pass `open` when an error or a button elsewhere must unfold it. Leave it out
  otherwise: an uncontrolled section starts open when the person chose **Show
  everything** (`useShowEverything` in `display-preference.tsx`).
- Show each choice as an `AdvancedOption`: name, state, one-sentence effect and
  one control. Do not use a bare checkbox.
- Simple-view text uses the person's words, such as "documents", not
  "knowledge base" or "store".

The Career evidence card (`career-evidence-card.tsx`) is the model.

## Web platform guidance

Before you build or rework a component, overlay, layout, animation, form,
media control, or a performance or accessibility fix, read
[`building-draftloop-web-ui`](../../.agents/skills/building-draftloop-web-ui/SKILL.md).
It looks the pattern up in [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance)
and lists where Redakloop's rules take precedence. Prefer a native element or
API over a hand-built one or a new dependency, with a fallback for browsers
that lack it.

| Agent       | How it finds the skill                                          |
| ----------- | --------------------------------------------------------------- |
| Codex       | `.agents/skills`, and the pointer in `AGENTS.md`                |
| Claude Code | A short file in `.claude/skills` that sends it to the same file |

Three choices are deliberate and should survive edits:

- **Pinned version.** Every command names an exact version, never `@latest`,
  and passes `--ignore-scripts`. Upgrade in one reviewed commit that changes
  the version in the skill body and its `metadata.upstream`.
- **Usage reporting off.** Every command sets `DISABLE_TELEMETRY=1`. By
  default the tool reports search queries and guide ids to its publisher.
- **No upstream installer or plugin.** Either would add an unpinned, always-on
  copy of the upstream skill to one agent only. The project skill gives every
  agent one committed file with the same scope and safeguards.

When guides shaped a change, add the skill's one-line `Web guidance:` note to
the PR body.

## Strings in two languages

Every visible string uses the Lingui macros, for example
``t`Create folder` `` from `@lingui/core/macro`, never a bare literal. Then:

```sh
pnpm i18n:extract
```

Translate each new entry in `packages/client-core/src/locales/fr/messages.po`, then
compile and check:

```sh
pnpm i18n:compile
pnpm i18n:check
```

`i18n:check` fails on a missing translation or a stale compiled catalog. A
development web build with `?locale=pseudo` shows any string that escaped
Lingui. The rules are in [ADR 0012](../adr/0012-screen-translations-with-lingui.md)
and [Languages](../reference/languages.md).

## Tests

- Model logic: `packages/ui/src/<feature>-model.test.ts`.
- Rendering: `<feature>.test.tsx` with `renderToStaticMarkup` from
  `react-dom/server`, including the host that offers no commands.
- Web host: `apps/web/src/<feature>-bridge.test.ts` checks each request's
  method, path and body.

```sh
pnpm vitest run packages/ui/src/<feature> apps/web/src/<feature>-bridge.test.ts
```

## Related

- [Architecture overview](../architecture/overview.md)
- [Add an API route](api-route.md) for the route the web host calls
- [Change checklist](change-checklist.md)
