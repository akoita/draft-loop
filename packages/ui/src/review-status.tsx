/**
 * What the review's header says about the run: one chip in the words Applications uses, and
 * whether the screen keeps to the essentials. Show everything keeps every detail in view.
 */
import { t } from "@lingui/core/macro";

import { Chip } from "./home.js";
import { applicationRunningLabel, applicationStatusLabel, type HomeTone } from "./home-model.js";
import type { ReviewFinding, ReviewRunState } from "./model.js";

export interface ReviewStatus {
  readonly label: string;
  readonly tone: HomeTone;
}

/**
 * The run's state in plain words, with the tone its chip takes. `ready` is true when the What now
 * box says nothing in the CV needs a decision, so the chip does not ask for one.
 */
export function reviewStatus(state: ReviewRunState, ready = false): ReviewStatus {
  switch (state) {
    case "awaiting-approval":
      if (ready) return { label: t`Ready to approve`, tone: "ready" };
      return { label: t`Needs your OK`, tone: "attention" };
    case "approved":
      return { label: applicationStatusLabel("approved"), tone: "ready" };
    case "exported":
      return { label: applicationStatusLabel("exported"), tone: "ready" };
    case "drafting":
    case "reviewing":
    case "revising":
      return { label: applicationRunningLabel(), tone: "progress" };
    case "paused":
      return { label: t`Paused`, tone: "attention" };
    case "provider-error":
      return { label: t`Model problem`, tone: "error" };
    case "stopped":
    case "budget-exhausted":
      return { label: t`Stopped`, tone: "attention" };
    case "collecting":
      return { label: applicationStatusLabel("collecting"), tone: "neutral" };
  }
}

export function ReviewStatusChip({
  state,
  ready,
}: {
  readonly state: ReviewRunState;
  readonly ready: boolean;
}) {
  const { label, tone } = reviewStatus(state, ready);
  return <Chip tone={tone}>{label}</Chip>;
}

/**
 * The queue filters worth a row of their own. Show everything lists them all; otherwise an empty
 * filter stays away unless it is the one in use, and one open finding needs no filter at all.
 */
export function shownQueueFilters<Filter extends { readonly id: string }>(
  filters: readonly Filter[],
  countOf: (filter: Filter) => number,
  selected: string,
  everything: boolean,
  findings: readonly Pick<ReviewFinding, "decision">[],
): readonly Filter[] {
  if (everything) return filters;
  if (findings.length === 0) return [];
  if (findings.length === 1 && findings[0]?.decision === "pending") return [];
  return filters.filter((filter) => filter.id === selected || countOf(filter) > 0);
}
