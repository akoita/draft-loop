# CV selection check

`pnpm eval:selection` selects from a frozen accomplishment ledger for a job's
weighted requirements, with one live grading call. The case-pack scorer then
counts how many of the pack's accomplishments the selection keeps. Use it
before turning the selection step on or changing its rule. It is manual and
paid, and never runs in hosted CI.

## Run it

Prerequisites:

- a private case pack (see [case-pack scoring](case-pack-scoring.md));
- a ledger built from it with [`pnpm eval:ledger`](ledger-check.md);
- a requirements file: a JSON list of `{ "id", "text", "priority" }`;
- `ANTHROPIC_API_KEY` in the environment (or `OPENAI_API_KEY` with
  `--company openai`).

```text
pnpm eval:selection --pack pack.json --ledger ~/eval/ledger/ledger.json \
  --requirements requirements.json --out ~/eval/selection --cap-usd 0.5
pnpm eval:case-pack pack.json ~/eval/selection/kept.md
```

- The role frame is the pack's dated roles.
- Matching uses the local embedder when it is installed
  (`draft-loop embeddings install`), otherwise words only; the first line
  says which.
- The command refuses to start when the grading calls (the grade and its
  breadth pass) could cost more than `--cap-usd` at the model's catalog price.
- `selection.json` and `kept.md` hold candidate material: keep `--out`
  private.
- It prints counts only: entries per tier, unanswered requirements, whether
  grading failed, and the cost.

## Results

Counts on the private PayFit case pack (31 accomplishments, 11
requirements, 7 roles), with the ledger built by Haiku from the reference CV.
The ledger is the ceiling: the selection can keep only what it holds.

| Date       | Version          | Matching   | Kept accomplishments | Requirements | Roles | Cost   |
| ---------- | ---------------- | ---------- | -------------------- | ------------ | ----- | ------ |
| 2026-12-06 | Ledger (ceiling) | none       | 25/31                | 8/11         | 7/7   | n/a    |
| 2026-12-06 | One grading call | words only | 20/31                | 8/11         | 7/7   | ~$0.03 |

The 5 accomplishments the ledger held but the selection cut matched no
requirement by words, so no model read them. The breadth pass (#3567) grades
such entries against the critical requirements.
