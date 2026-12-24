import { t } from "@lingui/core/macro";
/**
 * The review's work area: a one-line "Next:" status over the Findings, Coverage and Job tabs.
 *
 * The "Next:" line reads the footer's blocker kind, so it can never name a different step than
 * the gate below it enforces. Findings and Coverage share the side panel as tabs instead of
 * stacking, and coverage verdicts, which never block approval, fold to one summary line until
 * the reviewer asks for every card. The Job tab shows the job description the draft is written
 * for, which the setup inputs no longer show once a run exists.
 *
 * The chosen tab is a reading preference held in `sessionStorage` for the app session; it never
 * reaches the main process and changes nothing about the run.
 */

import { type JSX, type KeyboardEvent, useCallback, useRef, useState } from "react";
import { runEndedBeforeApproval } from "./application-run-order.js";
import type { ApprovalReadiness, ApprovalReadinessBlocker } from "./approval-readiness.js";
import { countedNouns } from "./counted-nouns.js";
import type { ReviewCoverageView } from "./coverage-contract.js";
import { coverageKindsSummary, coverageKindTallies } from "./coverage-kinds.js";
import {
  type ReviewScreenState,
  reviewFindingSummary,
  roundLimitRecoveryRequired,
} from "./model.js";
import { groupReadinessBlockers } from "./readiness-blocker-groups.js";
import {
  compactReadinessBlocker,
  compactReadinessBlockerGroup,
  type FooterBlocker,
} from "./review-footer.js";
import { noDraftGuidance } from "./review-no-draft.js";
import { reviewInProgress } from "./review-run-status.js";

export type ReviewWorkTabId = "findings" | "coverage" | "job";

const reviewWorkTabIds: readonly ReviewWorkTabId[] = Object.freeze([
  "findings",
  "coverage",
  "job",
] as const);

/** A final-check blocker as short as the "Next:" line needs, e.g. "relevance 22%". */
function shortReadinessBlocker(blocker: ApprovalReadinessBlocker): string {
  if (
    blocker.code === "unmet-rubric-threshold" &&
    blocker.dimension !== undefined &&
    blocker.score !== undefined
  ) {
    return `${blocker.dimension} ${(blocker.score * 100).toFixed(0)}%`;
  }
  return compactReadinessBlocker(blocker);
}

/**
 * The one step the reviewer takes next, derived from the footer's blocker so the two agree.
 * `readiness` names the failing final check when the footer reports one.
 */
export function nextStepLine(
  state: ReviewScreenState,
  blocker: FooterBlocker,
  readiness: ApprovalReadiness | null = null,
): string {
  switch (blocker.kind) {
    case "no-artifact":
      return reviewInProgress(state)
        ? t`Next: wait for the review`
        : noDraftGuidance(state.state).next;
    case "exported":
      return state.exportPath === null
        ? t`Next: export again to save a new copy`
        : t`Next: nothing left · the CV is exported`;
    case "approved":
      return t`Next: export`;
    case "waiting":
      if (roundLimitRecoveryRequired(state)) {
        return t`Next: return to reviewed Round ${state.round - 1}`;
      }
      if (reviewInProgress(state)) return t`Next: wait for the review`;
      if (!state.reviewComplete) {
        if (state.state === "paused") return t`Next: resume the review`;
        if (runEndedBeforeApproval(state.state))
          return t`Next: start a new review from Run details`;
        return t`Next: resume or retry the review`;
      }
      return t`Next: recover from the provider error`;
    case "findings": {
      const revisionLeft = state.round < state.providerTransmissionPreflight.budget.maxRounds;
      const { blocking } = reviewFindingSummary(state);
      const undecided = blocking.filter((finding) => finding.decision !== "accepted").length;
      if (revisionLeft && undecided === 0) return t`Next: request a revision`;
      return t`Next: decide ${countedNouns.blockingFinding(revisionLeft ? undecided : blocking.length)}`;
    }
    case "final-checks": {
      // Identical blockers count once, so "and N more" names distinct checks.
      const groups = groupReadinessBlockers(readiness?.blockers ?? []);
      const first = groups[0];
      if (first === undefined) return t`Next: approve or override`;
      const more = groups.length > 1 ? ` and ${groups.length - 1} more` : "";
      const label =
        first.count === 1
          ? shortReadinessBlocker(first.blocker)
          : compactReadinessBlockerGroup(first);
      return t`Next: approve or override (${label}${more})`;
    }
    case "edited-checks":
      return t`Next: approve to check your edits`;
    case "ready":
      return blocker.tone === "safe" ? t`Next: approve` : t`Next: check the warnings, then approve`;
  }
}

/** How many requirements the critic found covered, out of every assessed requirement. */
export interface CoverageTally {
  readonly covered: number;
  readonly total: number;
  readonly notCovered: number;
}

export function coverageTally(coverage: ReviewCoverageView): CoverageTally {
  const total = coverage.assessments.length;
  const covered = coverage.assessments.filter(
    (assessment) => assessment.status === "covered",
  ).length;
  return { covered, total, notCovered: total - covered };
}

/**
 * The folded coverage list in one line, e.g. "8 of 17 covered · 9 not covered", or for a run that
 * also checked the brief's responsibilities, "0 of 9 requirements covered · 2 of 4
 * responsibilities covered".
 */
export function coverageCollapsedSummary(coverage: ReviewCoverageView): string {
  const { covered, total, notCovered } = coverageTally(coverage);
  if (total === 0) return t`No requirements assessed`;
  const tallies = coverageKindTallies(coverage);
  if (tallies !== null) return coverageKindsSummary(tallies);
  return notCovered === 0
    ? t`${covered} of ${total} covered`
    : t`${covered} of ${total} covered · ${notCovered} not covered`;
}

/** A tab's short visible text, and the full wording screen readers hear instead. */
export interface ReviewWorkTabLabel {
  readonly id: ReviewWorkTabId;
  readonly label: string;
  readonly ariaLabel: string;
}

/** "Findings · 2", read as "Findings, 2 need action". */
export function findingsTabLabel(needsAction: number): ReviewWorkTabLabel {
  return {
    id: "findings",
    label: t`Findings · ${needsAction}`,
    ariaLabel: t`Findings, ${needsAction} need action`,
  };
}

/**
 * "Coverage · 8/17", read as "Coverage, 8 of 17 covered"; with responsibilities, "Coverage ·
 * 0/9 + 2/4", read as "Coverage, 0 of 9 requirements and 2 of 4 responsibilities covered".
 */
export function coverageTabLabel(coverage: ReviewCoverageView): ReviewWorkTabLabel {
  const tallies = coverageKindTallies(coverage);
  if (tallies !== null) {
    const { requirements, responsibilities } = tallies;
    return {
      id: "coverage",
      label: `Coverage · ${requirements.covered}/${requirements.total} + ${responsibilities.covered}/${responsibilities.total}`,
      ariaLabel: `Coverage, ${requirements.covered} of ${requirements.total} requirements and ${responsibilities.covered} of ${responsibilities.total} responsibilities covered`,
    };
  }
  const { covered, total } = coverageTally(coverage);
  return {
    id: "coverage",
    label: t`Coverage · ${covered}/${total}`,
    ariaLabel: t`Coverage, ${covered} of ${total} covered`,
  };
}

export const jobTabLabel = (): ReviewWorkTabLabel =>
  Object.freeze({
    id: "job",
    label: t`Job`,
    ariaLabel: t`Job description`,
  });

/** The selected tab when the review offers it, otherwise Findings, which every review has. */
export function availableReviewWorkTab(
  selected: ReviewWorkTabId,
  tabs: readonly ReviewWorkTabLabel[],
): ReviewWorkTabId {
  return tabs.some((tab) => tab.id === selected) ? selected : "findings";
}

/**
 * Where the "Next:" line can take the reviewer: the findings queue, the footer's approval gate,
 * or nowhere when the step happens elsewhere (waiting, approving, exporting).
 */
export type NextStepTarget = "findings" | "approval-gate";

export function nextStepTarget(blocker: FooterBlocker): NextStepTarget | null {
  if (blocker.kind === "findings") return "findings";
  if (blocker.kind === "final-checks" || blocker.kind === "edited-checks") return "approval-gate";
  return null;
}

/** Findings when any finding needs the reviewer, otherwise Coverage. */
export function defaultReviewWorkTab(needsAction: number): ReviewWorkTabId {
  return needsAction > 0 ? "findings" : "coverage";
}

/** `sessionStorage` key holding the reviewer's chosen tab. */
export const reviewWorkTabStorageKey = "draft-loop.review-work-tab";

type TabStorage = Pick<Storage, "getItem" | "setItem">;

export function readStoredReviewWorkTab(storage: TabStorage | undefined): ReviewWorkTabId | null {
  try {
    const raw = storage?.getItem(reviewWorkTabStorageKey) ?? null;
    return reviewWorkTabIds.includes(raw as ReviewWorkTabId) ? (raw as ReviewWorkTabId) : null;
  } catch {
    return null;
  }
}

export function writeStoredReviewWorkTab(
  storage: TabStorage | undefined,
  tab: ReviewWorkTabId,
): void {
  try {
    storage?.setItem(reviewWorkTabStorageKey, tab);
  } catch {
    // A blocked store only costs the preference, never the review.
  }
}

function sessionTabStorage(): TabStorage | undefined {
  try {
    return typeof globalThis.sessionStorage === "undefined" ? undefined : globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export interface ReviewWorkTab {
  readonly selected: ReviewWorkTabId;
  readonly select: (tab: ReviewWorkTabId) => void;
}

/**
 * The selected tab: the reviewer's choice for this session, or else the default. Without a choice
 * the tab follows new findings into Findings but never leaves it on its own, so deciding the last
 * finding does not pull the queue out from under the reviewer's focus.
 */
export function useReviewWorkTab(preferred: ReviewWorkTabId): ReviewWorkTab {
  const [chosen, setChosen] = useState<ReviewWorkTabId | null>(() =>
    readStoredReviewWorkTab(sessionTabStorage()),
  );
  const [held, setHeld] = useState<ReviewWorkTabId>(preferred);
  if (chosen === null && preferred === "findings" && held !== "findings") setHeld("findings");

  const select = useCallback((tab: ReviewWorkTabId) => {
    setChosen(tab);
    writeStoredReviewWorkTab(sessionTabStorage(), tab);
  }, []);

  return { selected: chosen ?? held, select };
}

export function reviewWorkTabDomId(tab: ReviewWorkTabId): string {
  return `review-work-tab-${tab}`;
}

/** The panels keep their existing ids, so links and focus targets into them still resolve. */
export function reviewWorkPanelDomId(tab: ReviewWorkTabId): string {
  return `${tab}-panel`;
}

/** The ARIA a panel carries while it sits under a tab. */
export interface ReviewWorkPanelProps {
  readonly role: "tabpanel";
  readonly id: string;
  readonly "aria-labelledby": string;
  /** The tab names the panel, so the panel's own landmark label steps aside. */
  readonly "aria-label": undefined;
  readonly hidden: boolean;
}

/**
 * Spread onto a panel's root element. Every panel stays mounted and is only hidden, so the
 * finding queue keeps its refs and the keyboard queue and the command palette can switch back.
 * Null when the panel stands alone and keeps its own landmark.
 */
export function reviewWorkPanelProps(
  tab: ReviewWorkTabId,
  selected: ReviewWorkTabId,
  tabbed: boolean,
): ReviewWorkPanelProps | null {
  if (!tabbed) return null;
  return {
    role: "tabpanel",
    id: reviewWorkPanelDomId(tab),
    "aria-labelledby": reviewWorkTabDomId(tab),
    "aria-label": undefined,
    hidden: tab !== selected,
  };
}

/**
 * The "Next:" line and the tablist over the panels. With a single tab, such as a run without
 * coverage, there is no tablist: a tablist of one is a control that does nothing.
 */
export function ReviewWorkTabs({
  next,
  onNext = null,
  tabs,
  selected,
  onSelect,
}: {
  /** Null when the page already says it, as the What now box does. */
  readonly next: string | null;
  /** Go to the place the next step happens; null keeps the line plain text. */
  readonly onNext?: (() => void) | null;
  readonly tabs: readonly ReviewWorkTabLabel[];
  readonly selected: ReviewWorkTabId;
  readonly onSelect: (tab: ReviewWorkTabId) => void;
}): JSX.Element {
  const tabRefs = useRef(new Map<ReviewWorkTabId, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = tabs.length - 1;
    const keyTargets: Readonly<Record<string, number>> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const target = keyTargets[event.key];
    const tab = target === undefined ? undefined : tabs[target];
    if (tab === undefined) return;
    event.preventDefault();
    onSelect(tab.id);
    tabRefs.current.get(tab.id)?.focus();
  };

  return (
    <div className="review-work">
      {next === null ? null : (
        <p className="next-step-line">
          {onNext === null ? (
            next
          ) : (
            <button className="next-step-action" type="button" onClick={onNext}>
              {next}
            </button>
          )}
        </p>
      )}
      {tabs.length < 2 ? null : (
        <div className="review-work-tablist" role="tablist" aria-label={t`Review work`}>
          {tabs.map((tab, index) => {
            const isSelected = tab.id === selected;
            return (
              <button
                className={`review-work-tab${isSelected ? " review-work-tab-selected" : ""}`}
                type="button"
                role="tab"
                id={reviewWorkTabDomId(tab.id)}
                aria-selected={isSelected}
                aria-controls={reviewWorkPanelDomId(tab.id)}
                aria-label={tab.ariaLabel}
                tabIndex={isSelected ? 0 : -1}
                key={tab.id}
                ref={(element) => {
                  if (element === null) tabRefs.current.delete(tab.id);
                  else tabRefs.current.set(tab.id, element);
                }}
                onClick={() => onSelect(tab.id)}
                onKeyDown={(event) => onKeyDown(event, index)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
