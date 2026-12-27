# ADR 0013: One writer, and checks that never edit

- Status: Accepted as an option, off by default
- Date: 2026-12-26
- Decision owners: Redakloop maintainers

## Context

[ADR 0003](0003-evidence-grounded-evaluator-optimizer.md) puts deterministic
checks between the author and the critic. Over time those checks also began to
repair the text: they cut unsupported clauses, dropped lines and added others.

- **True lines were damaged.** Word matching cannot tell a wrong name from a
  translated one, so correct lines lost words, mostly in French.
- **The writer never saw it.** It got no chance to put the fact right in its own
  words, and the CV read as edited by a machine.
- **Meaning went unchecked.** A line with the right words and a bigger claim
  passed.

General agents avoid this by one simple habit: the model writes, a tool answers,
and the model corrects its own text.

## Decision

Add a [writing loop](../architecture/writing-loop.md) behind
`DRAFT_LOOP_WRITING_LOOP`:

1. One writer writes and corrects every line.
2. Code accepts or refuses a line, with a reason, and never changes one.
3. Code settles only figures, dates and addresses. A reader from the critic's
   company settles meaning.
4. A line still refused at the end is left out and shown to the person.
5. A first reading sees only the job and the printed CV. One review then reads the
   CV as a recruiter, with all the evidence, and gives at most eight points, in
   place of the critique and its omission checks.
6. The two models discuss: the writer answers each point, the reviewer reads the
   answers and says whether it would send the CV. The rounds end when it would, or
   at the round limit, with what is left for the person to decide.
7. The writer works in few turns, three for a draft and two for a revision, and there
   is no plan step: it reads every passage before it writes.

The author–critic loop of ADR 0003 stays around it.

## Alternatives considered

- **Better word rules per language:** each rule fixed one case, and the next CV
  met another.
- **A model that repairs refused lines:** a second author with less context, and
  the same uneven voice.
- **A free agent with tools in a shell:** the closest to general agents, but it
  gives up the bounded steps, budgets and provenance the service promises.

## Consequences

- The review no longer lists every omission, so it can miss one the old checks
  named. It buys a short list a writer can act on.
- The person reads one voice, and each refused line comes with its reason.
- A wrong refusal costs a turn instead of a damaged line.
- Truth of meaning rests on a model's reading, so its accuracy must be measured
  before the loop becomes the default. So must the CVs, against today's process.
- Until then, both ways of writing are maintained.
