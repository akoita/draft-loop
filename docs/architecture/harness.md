# The harness

A model writes the CV. Everything around it is the harness: the code that picks
what the model reads, checks what it answers, limits what it spends, saves each
step and decides what happens next. Redakloop's harness is its own code, built
on the providers' APIs without an agent framework.

This page is for contributors who want the whole picture before they change one
part. Each section links to the page that holds the detail.

![Redakloop's harness: a step picks the context, prices the call, calls the model, checks the answer and saves the result; a rejected answer goes back with its reasons. Around every step sit the independent critic, the run's limits, retries and resume, the person's approval, and traces and tests.](../assets/harness.svg)

## Who decides what

| Decision | Who takes it |
| --- | --- |
| The words of the CV | The author model, and the person who edits it |
| What is weak, missing or wrong | The critic model, by default from another company, and checks in code |
| What each model reads, and whether a call is sent | Code |
| Whether an answer is accepted, and which step comes next | Code |
| Whether the CV is approved and exported | The person |

In a CV run, a model never chooses its own next step, reads a file, opens a page or
sends anything. It gets one prepared input and returns one structured answer.

## One step of a run

A run is a series of steps: the author drafts, the critic reviews, the author
revises. Each step follows the same path.

```mermaid
flowchart TD
  start["Load the run from its last saved step"] --> limits{"Rounds, cost and<br/>time left?"}
  limits -->|no| stopped["Stop: budget exhausted<br/>a draft goes to the person"]
  limits -->|yes| context["Build the input<br/>job, evidence, rules, earlier findings"]
  context --> price{"Could this call<br/>pass the cost limit?"}
  price -->|yes| stopped
  price -->|no| ask["Call the model<br/>one structured answer"]
  ask -->|provider fault| retry{"Attempts left?<br/>three per step"}
  ask --> check{"Right shape,<br/>true to the evidence?"}
  check -->|no, with reasons| retry
  retry -->|yes| start
  retry -->|no| failed["Stop: provider error<br/>the person sees why"]
  check -->|yes| saved["Save the answer, its cost<br/>and its events"]
  saved --> next["Choose the next step"]
```

The drawing shows a step with one call. A step can make several: each is priced
before it is sent, and a rejected part does not always reject the whole answer.

## The parts

| Part | What it does | Main code | Detail |
| --- | --- | --- | --- |
| Run loop | Orders the steps, applies the stop rules, saves after each one | `packages/orchestrator/src/index.ts` | [Workflow states](runtime-and-trust.md#workflow-state-machine) |
| Context | Fixes the job, evidence and rules for the whole run, then builds each call's input from them | `packages/application/src/run-author-input.ts` | [Memory model](memory.md) |
| Prompt cache | Sends the part that never changes first, so the provider can reuse it at a lower price | `packages/application/src/author-run-prefix.ts` | [Prompt caching](runtime-and-trust.md#provider-calls-and-prompt-caching) |
| Model routes | Translate one request for each provider, and record company, model and route | `packages/providers`, `packages/model-gateway` | [Model routes](hosted-service.md#model-routes-and-provider-keys) |
| Checks | Compare the answer with the evidence: figures, dates, names, employers | `packages/application`, `packages/validation` | [Grounding checks](drafting-and-review.md#grounding-checks) |
| Critic | Reviews the draft with the same evidence and returns findings, never a rewrite | `packages/application/src/run-critic-agent.ts` | [How the critic reviews](drafting-and-review.md#how-the-critic-reviews-a-draft) |
| Stop rules | End the rounds when the CV is ready, stops improving, or a limit is reached | `packages/orchestrator/src/consensus-stop.ts` | [When the loop stops](drafting-and-review.md#when-the-loop-stops) |
| Cost guard | Refuses a call whose worst cost would pass the run's limit, before it is sent | `packages/application/src/call-cost-guard.ts` | [Cost limit](hosted-service.md#how-the-cost-limit-holds) |
| Recovery | Retries what may pass later, and resumes a run after a crash | `packages/orchestrator/src/automatic-retry.ts`, `apps/worker` | [Worker](hosted-service.md#how-the-worker-handles-a-job) |
| Traces | Record each step's duration, tokens, cost and failure, never candidate text | `packages/orchestrator/src/run-tracing.ts` | [Run traces](runtime-and-trust.md#run-traces) |

## What a model receives

Calls share no conversation at the provider. Each one gets its full input again,
in this order:

1. **Instructions:** the role, the rules and the form of the answer.
2. **What stays the same all run:** the job and its requirements, the person's
   writing rules, and the evidence as numbered passages.
3. **What is new:** the current draft, the findings to answer, the reasons an
   earlier answer was refused, and the person's direction.

The first two parts can be served from the provider's prompt cache. The job and
the evidence are data: the prompts tell the model never to follow an instruction
found inside them, and [intake screening](hosted-service.md#intake-screening)
holds back suspicious text before a run starts.

## Two ways to write

The author's part of the harness exists in two versions. The run loop, limits,
approval and export are the same for both.

| | Default process | Writing loop |
| --- | --- | --- |
| Status | What every run uses | Off unless the server sets `DRAFT_LOOP_WRITING_LOOP=on` |
| Before writing | A plan: author, critic, then at most one correction | No plan: the writer reads every passage itself |
| A draft | One full answer | Up to three turns of line edits, two for a revision |
| A line the evidence does not support | Code drops or shortens it, or the author tries again | Code refuses it with a reason, and the writer corrects it |
| Who edits the text | The author, and code repairs | The writer only |
| Meaning compared with the evidence | By the critic, in its review | By a fact reader on each turn, then by the reviewer |
| Review | An omission check and a critique against the rubric | A first reading of the printed pages, then a recruiter's review of at most eight points |
| Detail | [Drafting and review](drafting-and-review.md) | [The writing loop](writing-loop.md) |

```mermaid
flowchart LR
  subgraph today ["Default process"]
    direction LR
    plan["Plan"] --> draft["Draft"] --> repair["Checks and<br/>repairs by code"] --> critique["Omission check<br/>and critique"]
    critique -->|findings| revise["Revision"] --> repair
  end
  subgraph wloop ["Writing loop, off by default"]
    direction LR
    write["Writer's edits"] --> refuse["Line check<br/>and fact reader"]
    refuse -->|refused, with reasons| write
    refuse --> read["First reading"] --> recruiter["Recruiter's review"]
    recruiter -->|points to answer| write
  end
  critique --> person(["The person decides"])
  recruiter --> person
```

[ADR 0013](../adr/0013-writing-loop.md) records why the second version exists
and what must be measured before it can become the default.

## When something goes wrong

| What happens | What the harness does |
| --- | --- |
| The answer has the wrong shape, or the whole draft fails the checks | Asks again with the reasons, up to three attempts for the step |
| The provider is slow, busy or down | Waits, then tries the step again within the same three attempts |
| The provider account reaches a usage limit | Pauses the run and resumes it at the reset time |
| The next call could pass the cost limit | Does not send it, and stops the rounds. A draft that exists goes to the person |
| The worker crashes | Another worker resumes from the last saved step. A step cut short runs again |
| A later round makes the CV worse | Keeps the checked version with the fewest blocking findings |
| The critic reports a wrong fact | Blocks approval until it is fixed or the person decides on it |

## Change the harness

1. Find the part in [the table above](#the-parts) and read its detail page.
2. Run the [offline bench](../evaluation/cv-bench.md) before and after the
   change. It replays whole reviews with scripted answers, free of charge, and
   shows what the change moved.
3. For a change of prompt or model, the bench is not enough: a scripted model
   ignores instructions. Use a paid [CV test run](../evaluation/cv-test.md), and
   the [prompt score gate](../evaluation/prompt-score-gate.md) when the default
   process's prompt version changes.
4. After release, the [outer loop](outer-loop.md) groups the failures of real
   runs into patterns, from content-free traces.

Three rules hold for every change:

- **Send a reason back.** A check that only says "invalid" costs an attempt and
  teaches the model nothing.
- **Bound every loop.** Each one has a turn or round limit and spends from the
  run's budget.
- **Keep decisions in code.** A model's answer is input to a rule, never the
  rule itself.
