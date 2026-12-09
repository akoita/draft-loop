# Accomplishment ledger check

`pnpm eval:ledger` builds an accomplishment ledger from a case pack's frozen
evidence on a live model, then the case-pack scorer counts how many of the
pack's accomplishments the ledger holds. Use it before changing the ledger
prompt or model. It is manual and paid, and never runs in hosted CI.

## Run it

Prerequisites: a private case pack (see
[case-pack scoring](case-pack-scoring.md)), the evidence file it was frozen
from, and `ANTHROPIC_API_KEY` in the environment.

```text
pnpm eval:ledger --pack pack.json --evidence evidence.md --out ~/eval/ledger --cap-usd 1
pnpm eval:case-pack pack.json ~/eval/ledger/ledger.md
```

- The profile is the pack's dated roles only, so the ledger is measured on
  what the evidence says.
- One call per role, and up to two follow-up calls for a role whose answer
  lists three entries or more. The command refuses to start when the calls could cost
  more than `--cap-usd` at the model's catalog price.
- `ledger.json` and `ledger.md` hold candidate material: keep `--out` private.
- The command prints counts only: entries per role, quoted and inferred
  fields, fields the app changed, proof strength, patterns and the cost.

## Results

| Date       | Model            | Evidence         | Accomplishments | Roles | Fields quoted | Cost   |
| ---------- | ---------------- | ---------------- | --------------- | ----- | ------------- | ------ |
| 2026-12-06 | claude-haiku-5-5 | private pack, reference CV | 25 of 31 | 7 of 7 | 143 of 154 | ~$0.07 |

No quoted field held a number its quote lacked. The six misses were absent
from the ledger, not worded differently.
