# v0.11.0 Desktop client alpha release evidence

**Status:** Released alpha — outcome not Validated  
**Recorded:** 2026-12-25  
**Stage:** Client-server version ([#1359](https://github.com/akoita/draft-loop/issues/1359))  
**Scope:** The desktop client's own changes since
[v0.10.0](stage-evidence-v0.10.0.md). It claims no CV quality result: the
[#1309](https://github.com/akoita/draft-loop/issues/1309) exit is not met.

## Delivered scope

All of it shipped in [#4104](https://github.com/akoita/draft-loop/pull/4104):

- **Sign-in through the system browser**, where saved passwords, passkeys and
  Google work ([how](../reference/cli-and-desktop.md#desktop-sign-in)). The
  hosted service names the client since `server-v0.26.201`.
- **A session that lasts between launches**, encrypted by the system keychain.
- **redakloop.com at first launch**, beside this computer's server.
- **The Redakloop icon** instead of Electron's.

## Release checks

All checks except the dry run ran at the release revision,
`31049a8a2ead933beb50a5f8188b8ff4f395d6bc`.

| Check | Result |
| --- | --- |
| Pull request [#4104](https://github.com/akoita/draft-loop/pull/4104) | All PR checks passed |
| `pnpm release:preflight` on Linux x64, in a cloud container | Passed: 11,186 tests, 380 skipped, and all 15 packaged acceptance checks |
| [Dry run](https://github.com/akoita/draft-loop/actions/runs/51827370133) at `e3e16206`, one server-only commit earlier | Passed, with packaged acceptance on Linux, macOS and Windows |
| [Publication run](https://github.com/akoita/draft-loop/actions/runs/51834814045) | Passed, with the same acceptance |
| Packaged client against a local Keycloak 26.8.4, before the merge | Password sign-in in a separate browser, a relaunch that stayed signed in (keychain simulated), and sign-out |

The client calls no provider, so no live model run was needed.

## Published release

The [v0.11.0 prerelease](https://github.com/akoita/draft-loop/releases/tag/v0.11.0)
was published at `2026-12-25T19:29:25Z`. The three ZIPs were downloaded from the
release page, and their hashes match `SHA256SUMS`.

| Asset | Bytes | SHA-256 |
| --- | --- | --- |
| `DraftLoop-win32-x64-0.11.0.zip` | 157,925,366 | `57007a14d5128907a08e8babf99eb453b9e985130e3fec352f1f009b5d9aa554` |
| `DraftLoop-darwin-arm64-0.11.0.zip` | 128,473,473 | `dce38a6abb497d6e2994385e22171a2c97225fb60460b34996a51a4fc77017b3` |
| `DraftLoop-linux-x64-0.11.0.zip` | 123,133,727 | `8431df36c9a62b37435083701e5454eb813dee598ce80d10c543a2086744076c` |

The release also attaches `release-manifest.json`, `SHA256SUMS` and a CycloneDX
SBOM with 2,337 components. Provenance attestation was not requested.

## Limitations

- The packages are not signed and do not update themselves.
- The archive and the executable keep the DraftLoop name.
- There is no offline drafting: the client needs its server.
- Voice answers and the operator screens need the web screen in a browser.
- Sign-in to the hosted service, and the Windows and macOS keychains, were not
  tested from the packaged client before this release.
