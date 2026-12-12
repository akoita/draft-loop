---
name: start-run
description: Start a Redakloop CV run for one job application once the candidate confirms its cost, within the agent token's monthly spend cap.
---

# Start a CV run

Use this only when the candidate asks you to start a CV run for one application. A run spends money.

1. Call `list_applications` and find the application by name or id. If several match, ask which one.
2. Call `estimate_run` with its id. Tell the candidate what one run reserves, what remains of the token's monthly cap, and the run's round limit. If `writer_recall_note` is not null, tell them what it says in full: it is a recorded result about the chosen writer, not a prediction, and it blocks nothing.
3. If `within_cap` is false, stop: say the cap is spent until next month, or the candidate creates a token with a higher limit.
4. Ask the candidate to confirm. Start nothing without a clear yes.
5. Call `start_cv_run` once, and keep the `operation_id` it answers. If its answer is lost or an error says to retry, call it again with the same `application_id` and that `operation_id`: it returns the run already started instead of starting another. Never call it again without the `operation_id` for the same request.
6. Say the run drafts and critiques on its own, and that they approve the draft and decide findings in Redakloop. To follow it, call `get_run_status` with the run id.

When `start_cv_run` says the requirements are not reviewed, tell the candidate to review the job's requirements in Redakloop first.

## When a call is refused

A refusal that names the `runs:start` scope means the candidate's agent token lacks it. Tell them to create a token with **Start runs and drafts** ticked and a monthly spend limit in Redakloop's Settings > Agents, then run `redakloop-mcp save-token`.
