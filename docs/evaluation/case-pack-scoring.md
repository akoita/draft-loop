# Case pack scoring

For: whoever compares CV drafts before and after an engine change (#3475).

A **case pack** freezes what one application is judged against. The scorer
reads a draft and prints counts and ids only, so the result can go in a GitHub
issue while the pack and the draft stay private.

```sh
pnpm eval:case-pack <pack.json> <draft.md> [findings-report.json]
```

- `draft.md` is a draft version from **Download report → Everything for
  analysis** (`drafts/vN.md`).
- `findings-report.json` is the JSON findings report of the same run. With it,
  the output counts blocking findings in the latest round.

## What a pack holds

| Field             | Meaning                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------- |
| `evidenceVersion` | The evidence the draft must come from. Compare only drafts built from the same version. |
| `accomplishments` | What a strong CV states, each with alternatives of phrases that must all appear         |
| `requirements`    | What the CV should meet, matched the same way                                           |
| `roles`           | Dated roles, found by employer name, with `YYYY` or `YYYY-MM` dates or `present`        |

The fictional example is
[`fictional-platform-engineer.json`](../../packages/evaluations/fixtures/case-packs/fictional-platform-engineer.json).

## What the output means

| Count                            | Reads                                                    |
| -------------------------------- | -------------------------------------------------------- |
| `accomplishments.stated / total` | Supported-accomplishment recall                          |
| `requirements.met / total`       | Requirement coverage                                     |
| `roles.present`, `outOfOrder`    | Roles kept, and roles listed out of newest-first order   |
| `bullets.openingMidSentence`     | Bullets that open with a lower-case letter               |
| `blockingFindings`               | Errors left in the latest round; `null` without a report |
| `missed`                         | Ids to look up in the private draft                      |

Matching ignores case, accents and punctuation, and needs whole words.

- **Accomplishments:** all phrases of an alternative must sit in one block (a
  bullet, a paragraph or a wrapped line). Skills, education, certification and
  language sections do not count, so a tool listed there is not an
  accomplishment stated.
- **Requirements:** phrases may appear anywhere in the draft.
- **Roles:** a role sits at the first line naming its employer next to a year,
  so an employer named in the summary does not change the order.

It is a proxy for meaning: read each missed id in the draft before trusting a result,
and add an alternative to the pack when the draft says the same thing in other
words.

## Privacy

Real packs, drafts and reports never enter the repository. Keep them on the
owner's machine; record only the printed counts in issues.

## When it fails

`Invalid case pack at <path>` names the first field to fix. A missing file
fails with the path that could not be read.
