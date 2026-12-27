# CV test run

`pnpm cv:test` writes one CV on your machine through the server's own code, so
you can compare two versions of the writing on the same evidence. It needs no
server, Docker or account. Without `--fixture` it calls the providers and costs
money.

## Run one

1. Put the evidence files (Markdown, text, PDF or Word) in one folder and the
   job post in a separate file, both outside the repository.
2. Export `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`.
3. Try the plumbing for free, then run it with a cost limit:

```sh
pnpm cv:test --out ~/cv/try --job ~/cv/job.md --sources ~/cv/evidence --fixture
pnpm cv:test --out ~/cv/run-1 --job ~/cv/job.md --sources ~/cv/evidence \
  --max-cost-usd 4 --allow-provider-data
```

The last line gives the state, the cost and the folder. `awaiting-approval`
means the draft is ready to read. Export `DRAFT_LOOP_WRITING_LOOP=on` first to
use the [writing loop](../architecture/writing-loop.md).

| Option | Meaning |
| --- | --- |
| `--out` | A new or empty folder that keeps the run |
| `--job` | The job post, one requirement per bullet or paragraph |
| `--sources` | An evidence file or folder; repeat it for more |
| `--max-cost-usd` | The run's cost limit; required for a paid run |
| `--allow-provider-data` | Confirms the evidence goes to the providers |
| `--preset` | The model pair, `balanced` by default |
| `--language`, `--max-rounds` | `en` and 2 by default |

The writer's model also reads the job post into requirements, as the server
does. That one small call comes before the run and is not in its cost limit.

## What the folder holds

| File | Content |
| --- | --- |
| `draft.md`, `draft.pdf` | The latest draft, and its pages in the Modern template |
| `drafts/` | Every version of the draft, as text and PDF |
| `record.json` | Models, prompt versions, rounds and findings |
| `result.json` | For a script: state, models, draft and findings; each step's round, cost, tokens and review; and how long each part took |
| `run.json` | The run's id, for `--resume` |
| `database/`, `files/` | The run's storage |

## When it stops early

A provider error ends the command with exit code 1 and names the error. Fix the
cause, such as an empty provider account, then continue from the last saved
step:

```sh
pnpm cv:test --out ~/cv/run-1 --resume --allow-provider-data
```

## Ask for one more correction

A run that waits for approval with a round and money left can be corrected once
more, within its own limits. The writer gets the last review's findings:

```sh
pnpm cv:test --out ~/cv/run-1 --revise --allow-provider-data
```

A correction made more than a few minutes after the draft pays to read the
evidence again. When little money is left, the writer may then get one turn
instead of two. Add `--max-cost-usd` to raise the run's limit; it counts what the
run already spent, and also works with `--resume`.

The command refuses a run with no round left. A correction you ask for never
falls back to the version before it.

## How it works

```mermaid
flowchart LR
  files[Job post and evidence] --> driver[Hosted driver]
  driver --> pg[("Postgres in this process")]
  driver --> disk[(Files in --out)]
  driver --> models[Claude writer, OpenAI reviewer]
```

The storage is the server's: the same migrations, grants and row-level security,
on [PGlite](https://pglite.dev), a Postgres that runs inside Node. Runs always
revise on their own up to `--max-rounds`. For a free check of the pipeline with
scripted answers, use the [offline CV bench](cv-bench.md).
