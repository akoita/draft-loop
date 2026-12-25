# v0.10.0 Desktop client alpha release evidence

**Status:** Released alpha — outcome not Validated  
**Recorded:** 2026-12-25  
**Stage:** Client-server version ([#1359](https://github.com/akoita/draft-loop/issues/1359))  
**Scope:** The desktop client's own changes since
[v0.9.0](stage-evidence-v0.9.0.md). It claims no CV quality result: the
[#1309](https://github.com/akoita/draft-loop/issues/1309) exit is not met.

## Delivered scope

The screens come from the server, so this release carries only the shell:

- **Safer remembered sign-in:** the owner token goes only to a server that
  proves it holds the same token, checked before every page load (#2185, #2228).
- **French and English shell:** menus, dialogs and the server picker follow the
  screen language (#2376).
- **The Redakloop name** in the window, menus and dialogs (#3302).
- **New-version notice:** it reads the `v*` tags, so frequent server releases no
  longer hide a desktop release (#4097).

## Release checks

All checks ran at the release revision,
`f27ee407fcb6963b6ae4245c8cae2e0edec7c3c5`.

| Check | Result |
| --- | --- |
| Preparation PR [#4097](https://github.com/akoita/draft-loop/pull/4097) | All PR checks passed |
| `pnpm release:preflight` on Linux x64, in a cloud container | Passed: 11,171 tests, 380 skipped, and all 13 packaged acceptance checks |
| [Dry run](https://github.com/akoita/draft-loop/actions/runs/51816097974) | Passed, with packaged acceptance on Linux, macOS and Windows |
| [Publication run](https://github.com/akoita/draft-loop/actions/runs/51818058385) | Passed, with the same acceptance |

The client calls no provider, so no live model run was needed.

## Published release

The [v0.10.0 prerelease](https://github.com/akoita/draft-loop/releases/tag/v0.10.0)
was published at `2026-12-25T17:08:25Z`. The three ZIPs were downloaded from the
release page, and their hashes match `SHA256SUMS`.

| Asset | Bytes | SHA-256 |
| --- | --- | --- |
| `DraftLoop-win32-x64-0.10.0.zip` | 157,904,008 | `38dbb3644340e7577531f18a5acea9c46bb5758123760d8e74164a36a8ea4c09` |
| `DraftLoop-darwin-arm64-0.10.0.zip` | 128,597,661 | `2052940b8af7b2e0f4ae7006dafb28baa6c4b1dd2e407ec08117c923b974b26a` |
| `DraftLoop-linux-x64-0.10.0.zip` | 123,111,614 | `a84759a583f1b39a62c25addafe7fe027549256546171aefc7a4961a020d59bd` |

The release also attaches `release-manifest.json`, `SHA256SUMS` and a CycloneDX
SBOM with 2,337 components. Provenance attestation was not requested.

## Limitations

- The packages are not signed and do not update themselves.
- The archive and the executable keep the DraftLoop name.
- There is no offline drafting: the client needs its server.
- The window gives pages no microphone, so voice answers need the web screen.
- The window stays on its server and sign-in page, so Continue with Google
  needs a browser.
- Packaged acceptance uses a scripted server in owner-token mode. Sign-in to
  the hosted service from the packaged client was not tested for this release.
