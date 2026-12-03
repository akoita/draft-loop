# Plan output check

For a developer who changes the application plan call, its prompt or its output
cap. `pnpm eval:plan-output` shows how many output tokens the plan call uses
and whether it stops at its cap (#3390).

**Status:** a run without a model profile sends a 16,384-token cap. At the
earlier 4,096 tokens, 1 of 5 calls stopped at the cap on the large case.

## Run it

The check is manual and paid, and never runs in hosted CI. It needs the
owner's go and a named cap, and sends only a fictional job and career.

```sh
pnpm eval:plan-output --arms no-profile,profile --repetitions 3 --cap-usd 0.40
```

- **Needs:** `ANTHROPIC_API_KEY` for the default model, the Economy writer.
  `--company`, `--model` and `--profile` pick another one.
- **Expect:** one line per call and exit code 0. A call costs about three
  cents.
- **Arms:** `no-profile` sends the fallback cap; `profile` sends the profile's
  budget and reasoning level.
- **Cap:** the command stops before a call that could pass `--cap-usd` at the
  model's catalog price and full output budget. Each call is tried once.

## Read the result

| Output | Meaning | What to do |
| --- | --- | --- |
| `completed, N output tokens` | The plan fitted; N counts thinking too | Compare N with the cap |
| `plan N characters` | The size of the plan itself | About four characters a token |
| `failed (invalid-response; max_tokens)` | The call stopped at its cap | Find what grew: the plan or the thinking |
| `failed (...)` with another reason | The call or its answer failed | Fix the key or the request, then rerun |

## Case

The posting and the career are fictional and live in
`packages/application/src/plan-output-check-case.ts`: 14 requirements and 120
evidence items, about 28,000 characters, as a long career with full-source
evidence sends.

## Results

Economy writer, 2026-12-03, one attempt per call.

| Arm | Cap | Calls | Stopped at the cap | Output tokens | Plan size |
| --- | --- | --- | --- | --- | --- |
| No profile, before | 4,096 | 5 | 1 | 2,418 to 4,096 | 3,514 to 4,124 characters |
| No profile, now | 16,384 | 3 | 0 | 3,595 to 4,195 | 3,441 to 4,072 characters |
| Economy profile | 64,000 | 2 | 0 | 711 to 2,949 | 2,512 to 4,176 characters |

The plan itself stays near 1,000 tokens in every arm. What varies is the
thinking before it, which a call without a profile cannot bound. The sample is
small: it shows the stop and that more room removes it, not a rate.

## Which runs have no profile

A hosted run gets a profile when its writer and critic together match a
preset. Any other pair runs without one, so its plan call uses the fallback
cap. The draft call states its own larger ceiling and was not affected.
