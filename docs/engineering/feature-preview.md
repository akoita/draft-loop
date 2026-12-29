# Preview a feature

For a developer or agent who wants some organisations to try a new feature on a
hosted server before everyone sees it. Two settings, read by the API and the
worker, decide who does. A preview is no substitute for testing on staging:
migrations and shared code still reach everyone.

## Who sees a feature

| The feature's own setting | In `DRAFT_LOOP_PREVIEW_FEATURES` | Who sees it |
| --- | --- | --- |
| `off` or unset | No | Nobody |
| `off` or unset | Yes | Organisations in `DRAFT_LOOP_PREVIEW_ORGANISATIONS` |
| `on` | Either | Everyone |

Both settings are comma-separated lists. To launch, set the feature's own
setting to `on`, then take it off the preview list. To stop a preview, take it
off the list: what it already saved stays.

```text
DRAFT_LOOP_PREVIEW_FEATURES=certifications,repository-facts
DRAFT_LOOP_PREVIEW_ORGANISATIONS=example-organisation
```

- **An unknown feature name is ignored** and stays off, so the release before a
  new feature still starts with the same settings. Check the spelling when a
  preview does not show.
- **A malformed organisation id stops the start.** There is no `*`: the
  feature's own setting is how everyone gets it.
- **Never commit a real organisation id** to this repository.

## Add a feature

1. Add its name to `previewFeatures` in
   `packages/application/src/feature-previews.ts`.
2. **API.** Read its reach with `readFeatureReach` in `apps/api/src/config.ts`,
   and leave it out for other organisations in `tenantFeatures` in
   `apps/api/src/hosted-application.ts`. Its routes then answer as they do on a
   server without the feature.
3. **Worker.** If it queues jobs or sweeps organisations, check `featureFor`
   before reading or paying for anything. A job may have been queued before the
   organisation left the preview.
4. **Screen.** Add `previewSchema` to its answer and show `PreviewTag`, so the
   person knows that others do not see it.
5. Test a listed and an unlisted organisation in the API and the worker.

```sh
pnpm vitest run packages/application/src/feature-previews.test.ts apps/api/src/feature-preview-routes.test.ts apps/worker/src/repository-
```

Expected: all tests pass.
