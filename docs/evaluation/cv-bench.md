# Offline CV bench

`pnpm eval:bench` runs full CV reviews on your machine with scripted model
answers and compares each result with an accepted baseline. Use it to check a
change to the CV pipeline before any paid or hosted run. It needs no key,
network or server, and takes under a minute. To write a real draft with paid
models, use the [CV test run](cv-test.md).

```sh
pnpm eval:bench                                        # every scenario
pnpm eval:bench --list                                 # what each scenario does
pnpm eval:bench --scenario roles-left-out --settings staging --out /tmp/bench
pnpm eval:bench --update                               # accept the new outcomes
```

The command exits with 1 and prints each changed value when an outcome differs
from the baseline. CI runs the same comparison as a test.

## What runs

Only the model answers are scripted. Everything else is the real code: request
building, answer parsing, checks, repairs, retries, storage and Autopilot.

```mermaid
flowchart LR
  case[Fictional case] --> evidence[Evidence and job post]
  evidence --> profile[Career profile]
  profile --> ledger[Accomplishment list]
  ledger --> plan[Selection and plan]
  plan --> writer[Writer]
  writer --> checks[Grounding, app additions, checks]
  checks --> critic[Critic]
  critic -->|round 2| writer
  critic --> outcome[Outcome]
  outcome --> compare[Compare with the baseline]
  script[Scripted model answers] -.-> profile
  script -.-> ledger
  script -.-> plan
  script -.-> writer
  script -.-> critic
```

Each scenario runs under three settings:

| Settings       | Accomplishment selection | Lines added by the app |
| -------------- | ------------------------ | ---------------------- |
| `staging`      | On                       | On                     |
| `production`   | Off                      | Off                    |
| `writing-loop` | Off                      | Off                    |

`writing-loop` is `production` with the [writing loop](../architecture/writing-loop.md)
on. Its scripted writer never corrects a line or answers a note, so a fault the
scenario stages stays in the outcome: the bench shows that code reports it and
adds nothing.

## Work on a pipeline change

1. Run the scenario closest to your change with `--out <folder>`. The folder
   gets the draft, the findings, the outcome and every model call with its
   input.
2. Change the pipeline and run it again. The `CHANGED` lines show the effect.
3. Run every scenario, so a fix for one does not worsen another.
4. When each change is intended, run `--update` and commit `baseline.json`.
   Its diff shows the effect to the reviewer.

The baseline records what the pipeline does today, not what it should do. Some
accepted outcomes are known faults, such as accomplishments listed under
`misplaced`.

## Add a scenario or a case

- **Scenario:** add an entry to
  [`scenarios.ts`](../../packages/application/src/cv-bench/scenarios.ts). It
  describes how the writer or the critic misbehaves, then run `--update`.
- **Case:** write a JSON file shaped like the
  [fictional one](../../packages/evaluations/fixtures/cv-bench/fictional-ai-engineer.json)
  and pass it with `--case`. Cases in the repository are fictional.
- **Private case:** keep the file outside the repository. With `--case`, the
  command refuses an `--out` folder inside the repository and compares nothing
  with the baseline.

## What it cannot show

- **Writing quality:** the scripted writer copies the evidence's words. Judge
  real wording with a paid [live evaluation](prompt-score-gate.md).
- **Prompt changes:** a scripted model ignores instructions, so a prompt edit
  changes nothing here.
- **How often a fault happens:** each scenario stages one fault; it says
  nothing about how frequent it is with a given model.
- **Scale:** the case holds 19 accomplishments. A real career can hold hundreds
  of passages, which the model may handle differently.
- **The hosted stack:** the bench runs the server's storage on a Postgres inside
  its own process. The worker, the queue and Cloud Run have their own tests.
- **Semantic matching:** it matches by words, because the embedding model is
  not installed.

The printed cost is an estimate from text length at list prices. Compare it
between two bench runs only.
