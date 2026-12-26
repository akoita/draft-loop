# v0.12.0 Desktop client alpha release evidence

**Status:** Released alpha — outcome not Validated  
**Recorded:** 2026-12-26  
**Stage:** Client-server version ([#1359](https://github.com/akoita/draft-loop/issues/1359))  
**Scope:** The desktop client's own changes since
[v0.11.0](stage-evidence-v0.11.0.md). It claims no CV quality result: the
[#1309](https://github.com/akoita/draft-loop/issues/1309) exit is not met.

## Delivered scope

Both changes shipped in [#4161](https://github.com/akoita/draft-loop/pull/4161):

- **Copy buttons work in the window.** Pages may write text to the clipboard,
  and still cannot read it.
- **Server > Open the shared link you copied** opens a
  [shared review](../features/review-and-export.md#share-a-review-read-only) in
  the window, only on a server in the person's list.

## Release checks

All checks ran at the release revision,
`35390efdc192abfa9f1b96b0d85b2d7e4ba6442f`, except those of the pull request.

| Check | Result |
| --- | --- |
| Pull requests [#4161](https://github.com/akoita/draft-loop/pull/4161) and [#4162](https://github.com/akoita/draft-loop/pull/4162) | All required checks passed |
| `pnpm release:preflight` on Linux x64, in a cloud container | Passed: 11,390 tests, 388 skipped, and all 17 packaged acceptance checks |
| [Dry run](https://github.com/akoita/draft-loop/actions/runs/51987824570) | Passed, with packaged acceptance on Linux, macOS and Windows |
| [Publication run](https://github.com/akoita/draft-loop/actions/runs/51989646685) | Passed, with the same acceptance |

The acceptance now also copies from a page and opens a copied shared link. The
client calls no provider, so no live model run was needed.

## Published release

The [v0.12.0 prerelease](https://github.com/akoita/draft-loop/releases/tag/v0.12.0)
was published at `2026-12-26T18:40:48Z`. The three ZIPs were downloaded from the
release page, and their hashes match `SHA256SUMS`.

| Asset | Bytes | SHA-256 |
| --- | --- | --- |
| `DraftLoop-win32-x64-0.12.0.zip` | 157,925,997 | `d2c08e2dbb3ed89c5600793d398ff4230c1a52118232e48b72e529313bb0d565` |
| `DraftLoop-darwin-arm64-0.12.0.zip` | 128,474,107 | `2d3275d88ee105f936fd3ef266a79620646cddf764da1be9da938e16813cd023` |
| `DraftLoop-linux-x64-0.12.0.zip` | 123,134,354 | `159017fee946a3e78f2ac45e571f783e4f6a4f6881ab2048db6b52daf67e4e22` |

The release also attaches `release-manifest.json`, `SHA256SUMS` and a CycloneDX
SBOM with 2,337 components. Provenance attestation was not requested.

## Limitations

- The packages are not signed and do not update themselves.
- The archive and the executable keep the DraftLoop name.
- There is no offline drafting: the client needs its server.
- Voice answers and the operator screens need the web screen in a browser.
- A shared link selected in another application opens in the browser.
- On a server up to `server-v0.26.209`, sign in before opening a shared link:
  a link opened on the sign-in screen is not kept.
- Opening a real shared review on the hosted service was not tested from the
  packaged client before this release.
