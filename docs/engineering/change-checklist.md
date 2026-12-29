# Change checklist

Run through this list before you open a pull request. Each line names a place
that a small change can quietly break. In the PR body, say which lines applied
and what you deferred, under the template's impact sections.

## Boundaries

- [ ] Domain logic stays in `packages/*`. `apps/*` are adapters, and the
      dependency rules in [AGENTS.md](../../AGENTS.md#architecture-boundaries)
      still hold.
- [ ] New logic lives in a feature module, not in a frozen hotspot file.
      `pnpm architecture:hotspots` fails on growth; when you shrink a hotspot,
      lower its limit in `scripts/architecture-hotspots.mjs`.
- [ ] No provider SDK call outside `packages/providers` and
      `packages/model-gateway`.

## Contracts

- [ ] Persisted or exchanged data has a Zod schema in `packages/schemas`.
- [ ] An API change regenerates the clients' types
      ([Add an API route](api-route.md)).
- [ ] A storage change updates the port in `packages/storage`, its Postgres
      implementation in `packages/storage-postgres` and the conformance suite.

## People and data

- [ ] Every new screen string goes through Lingui, in English and French;
      `pnpm i18n:check` passes ([Add a shared screen](shared-screen.md)).
- [ ] Browser UI work looked up its pattern with
      [`building-draftloop-web-ui`](../../.agents/skills/building-draftloop-web-ui/SKILL.md),
      and the PR body carries its `Web guidance:` line when a guide applied.
- [ ] Material sent to a provider respects sensitivity tiers, screening and,
      in sign-in mode, the candidate's consent
      ([Sensitivity and screening](../features/sensitivity-and-screening.md)).
- [ ] Logs carry ids, never candidate material.
- [ ] Fixtures, tests and docs use fictional people, employers and jobs only.
- [ ] The PR title, body and commit messages carry no ids, emails, real
      names or infrastructure names. The Public text check workflow scans
      them; run `node scripts/public-text-check.mjs` on a draft to check first.
- [ ] Model and provider identities are recorded; no claim, date or metric is
      invented.

## Agents

- [ ] A capability an agent could use is considered for an MCP tool in
      `apps/mcp`. An agent token reaches only the routes `request-auth.ts`
      allows it.
- [ ] A new MCP tool is named in its row's **Agent access** cell.

## Docs and release

- [ ] The [feature catalog](../features/README.md) row and its page are
      updated; `pnpm lint:docs` checks them.
- [ ] A capability a member can reach has a section in the in-app
      [user guide](../features/help.md#keeping-it-current), in English and
      French.
- [ ] Reference pages, architecture pages and the roadmap say what is true now.
- [ ] The PR title says what changed in plain words. It becomes a line of the
      [server release notes](../operations/server-deploy.md#server-release-notes),
      grouped by its `feat`, `fix` or other type.
- [ ] `server-release.json` changes when a known limitation ends or appears, or
      a milestone starts. It holds no text about one release.

## Checks

- [ ] A new author or critic prompt version, or a new default model, has its
      `pnpm eval:live` score or a dated waiver in
      `packages/evaluations/prompt-scores.json`; `pnpm eval:scores` checks it
      ([Prompt score gate](../evaluation/prompt-score-gate.md)).
- [ ] CodeQL and the workflow audit (zizmor) have no new finding on the PR.
      Their CI jobs run only in CI; read their results on the PR.
- [ ] `pnpm security:audit` passes. A production advisory you cannot fix yet
      is accepted in `.audit-accept.json` with a reason and an expiry date
      ([SECURITY.md](../../SECURITY.md#accept-a-dependency-advisory-for-now)).

Run the focused tests of the packages you changed while you work. Before the
PR, run the full gate once:

```sh
pnpm format && pnpm validate
```

Paid model runs need the owner's go and a named cost cap. Tests use scripted
fakes or demo mode, which call no provider.
