# Brief extraction check

For a developer who changes the job brief extraction prompt or its model.
`pnpm eval:brief-extraction` shows whether an extracted brief keeps every
responsibility a job posting lists (#3387).

**Status:** `opportunity-extraction-v5` is the prompt in use (2026-12-06). It
makes the v4 brief, then a second call reads the whole posting (#3489). On the
long case it kept all nine responsibilities in 9 of 9 briefs, and gave a full
reading (45 of 45 sentences classed) in 8 of 9; the other brief was kept without
a reading. v4 kept nine in 6 of 6, v3 in 4 of 6. Each v5 line also reports the
reading, or why it was dropped or failed.

## Run it

The check is manual and paid, and never runs in hosted CI. It needs the
owner's go and a named cap, and sends only a fictional posting.

```sh
pnpm eval:brief-extraction --case long --repetitions 6 --cap-usd 0.15 \
  --out ~/draft-loop-eval/brief
```

- **Needs:** `ANTHROPIC_API_KEY` for the default model, the Economy writer.
  `--company` and `--model` pick another one.
- **Expect:** one line per call and exit code 0. A v5 brief costs about two
  cents: the brief and the reading are two calls.
- **Compare two prompts:** add
  `--prompt-versions opportunity-extraction-v3,opportunity-extraction-v4`.
  Each version runs `--repetitions` times.
- **Cap:** the command refuses to start when the calls could cost more than
  `--cap-usd` at the model's catalog price and full output budget.

## Read the result

```mermaid
flowchart TD
  A[Each listed responsibility] --> B{An entry's text holds<br/>60% of its content words?}
  B -- yes --> K[Accounted, by text]
  B -- no --> C{An entry's source quote does?}
  C -- yes --> Q[Accounted, by quote only:<br/>read the entry]
  C -- no --> L[Left out]
```

| Output | Meaning | What to do |
| --- | --- | --- |
| `left out: none` | Every listed line has an entry | Nothing |
| `left out: <ids>` | The brief dropped those lines | Fix the prompt, then compare versions |
| `by quote only` above 0 | An entry merged or reworded a line | Read the saved brief in `--out` |
| `not in the posting` above 0 | An entry states a responsibility the posting lacks | Read the saved brief in `--out` |
| `the extraction failed (...)` | The call or its answer failed; the reason follows | Fix the key or the request, then rerun |

Exit code 1 means a call failed or a brief on the prompt in use left a line
out. A matching count never passes on its own: each line is matched by its
words, which is a proxy for meaning.

## Cases

Both postings are fictional and live in
`packages/application/src/brief-extraction-check-case.ts`.

| Case | Shape | Use |
| --- | --- | --- |
| `long` (default) | About 4,500 characters, long sections, nine responsibilities that share themes | Finds selection among similar lines |
| `short` | About 1,500 characters, nine distinct responsibilities | Sanity check; v3 kept all nine in 8 of 8 |

## Results

Economy writer, 2026-12-03, six briefs per version on the `long` case.

| Prompt | Briefs with all nine | Fewest kept in one brief | Cost |
| --- | --- | --- | --- |
| `opportunity-extraction-v3` | 4 of 6 | 4 of 9 | US$0.05 |
| `opportunity-extraction-v4` | 6 of 6 | 9 of 9 | US$0.05 |

Six briefs a side is a small sample: it shows the drop and the direction of
the fix, not a rate. The briefs that failed left out the general team lines
and the lines that resemble another one.

## When you change the prompt

1. Add the new text to `opportunityExtractionPrompts` in
   `packages/application/src/local-extraction-ports.ts` under a new version.
2. Run the comparison above with the owner's go.
3. Point `opportunityExtractionPromptVersion` at the new version and update
   the results table.
