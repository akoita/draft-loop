import type { CandidateBlockAddition, CandidateBlockEdit } from "@draft-loop/orchestrator";
import {
  type ArtifactEvidenceReference,
  artifactEvidenceReferenceSchema,
} from "@draft-loop/schemas";
import type { DecisionRecord, JsonValue } from "@draft-loop/storage";
import { z } from "zod";

import type { FindingDecision, RecordReviewDecisionCommand } from "./index.js";

const findingDecisions: ReadonlySet<string> = new Set([
  "pending",
  "accepted",
  "rejected",
  "deferred",
  "overridden",
]);

/** A line the candidate added to the draft under review, as recorded. */
export interface RecordedReviewAddition {
  readonly afterBlockId: string;
  readonly text: string;
  readonly evidence: readonly ArtifactEvidenceReference[];
  /** The accomplishment the line is built from, when the record names one. */
  readonly source?: { readonly profileId: string; readonly entryId: string };
}

interface RecordedReviewChoices {
  readonly decisions: ReadonlyMap<string, FindingDecision>;
  /** The reason the candidate typed for a finding's latest decision, when they gave one. */
  readonly rationales: ReadonlyMap<string, string>;
  readonly edits: ReadonlyMap<string, string>;
  /** By addition id, in the order the candidate first added them. */
  readonly additions: ReadonlyMap<string, RecordedReviewAddition>;
}

const evidenceListSchema = z.array(artifactEvidenceReferenceSchema);
const additionSourceSchema = z.object({ profileId: z.string().min(1), entryId: z.string().min(1) });

/**
 * The candidate's latest decision per finding, and latest edit per block and added lines of the
 * artifact under review: an edit or an addition recorded against an earlier version does not carry
 * over to a revision (#1900). An addition recorded again with an empty text is taken back.
 */
export function recordedChoices(
  records: readonly DecisionRecord[],
  artifactId: string | undefined,
): RecordedReviewChoices {
  const decisions = new Map<string, FindingDecision>();
  const rationales = new Map<string, string>();
  const edits = new Map<string, string>();
  const additions = new Map<string, RecordedReviewAddition>();
  const ordered = [...records].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  for (const { payload, rationale, artifactId: recordArtifactId } of ordered) {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) continue;
    const { action, findingId, decision, blockId, replacementText } = payload as Readonly<
      Record<string, unknown>
    >;
    if (
      action === "finding-decision" &&
      typeof findingId === "string" &&
      typeof decision === "string" &&
      findingDecisions.has(decision)
    ) {
      decisions.set(findingId, decision as FindingDecision);
      if (rationale === defaultFindingRationale(decision)) rationales.delete(findingId);
      else rationales.set(findingId, rationale);
    }
    if (
      action === "edit-block" &&
      recordArtifactId === artifactId &&
      typeof blockId === "string" &&
      typeof replacementText === "string"
    )
      edits.set(blockId, replacementText);
    if (action === "add-block" && recordArtifactId === artifactId) {
      const { additionId, afterBlockId, text, evidence, source } = payload as Readonly<
        Record<string, unknown>
      >;
      const references = evidenceListSchema.safeParse(evidence);
      if (
        typeof additionId !== "string" ||
        typeof afterBlockId !== "string" ||
        typeof text !== "string" ||
        !references.success
      )
        continue;
      if (text.trim() === "") additions.delete(additionId);
      else {
        const named = additionSourceSchema.safeParse(source);
        additions.set(additionId, {
          afterBlockId,
          text,
          evidence: references.data,
          ...(named.success ? { source: named.data } : {}),
        });
      }
    }
  }
  return { decisions, rationales, edits, additions };
}

/** The lines the candidate added to one artifact version, as approval applies them. */
export function recordedReviewAdditions(
  records: readonly DecisionRecord[],
  artifactId: string,
): readonly CandidateBlockAddition[] {
  return [...recordedChoices(records, artifactId).additions].map(
    ([additionId, { afterBlockId, text, evidence }]) => ({
      additionId,
      afterBlockId,
      text,
      evidence,
    }),
  );
}

/** What the log says of a finding decision the candidate gave no reason for. */
function defaultFindingRationale(decision: string): string {
  return `Candidate marked the finding as ${decision}.`;
}

/** What the decision log stores for one review choice: its type, its reason and its payload. */
export function reviewDecisionRecord(command: RecordReviewDecisionCommand): {
  readonly type: "accept-finding" | "reject-finding" | "edit";
  readonly rationale: string;
  readonly payload: JsonValue;
} {
  switch (command.kind) {
    case "edit":
      return {
        type: "edit",
        rationale: "Candidate edited an artifact block in the desktop review.",
        payload: {
          action: "edit-block",
          blockId: command.targetId,
          replacementText: command.replacementText,
        },
      };
    case "addition":
      return {
        type: "edit",
        rationale:
          command.text.trim() === ""
            ? "Candidate took back a line added in the review."
            : "Candidate added a line to the draft in the review.",
        payload: {
          action: "add-block",
          additionId: command.targetId,
          afterBlockId: command.afterBlockId,
          text: command.text,
          evidence: JSON.parse(JSON.stringify(command.evidence)) as JsonValue,
          ...(command.source === undefined ? {} : { source: { ...command.source } }),
        },
      };
    case "finding":
      return {
        type: findingDecisionType(command.decision),
        rationale: command.rationale ?? defaultFindingRationale(command.decision),
        payload: {
          action: "finding-decision",
          findingId: command.targetId,
          decision: command.decision,
        },
      };
  }
}

/** The block of the draft a block edit or an added line must name; none for a finding decision. */
export function reviewDecisionBlockId(command: RecordReviewDecisionCommand): string | undefined {
  if (command.kind === "edit") return command.targetId;
  return command.kind === "addition" ? command.afterBlockId : undefined;
}

/** The candidate's latest edit per block of one artifact version, as approval applies them. */
export function recordedReviewEdits(
  records: readonly DecisionRecord[],
  artifactId: string,
): readonly CandidateBlockEdit[] {
  return [...recordedChoices(records, artifactId).edits].map(([blockId, text]) => ({
    blockId,
    text,
  }));
}

/** The stored decision type one recorded finding decision is filed under. */
export function findingDecisionType(
  decision: Extract<RecordReviewDecisionCommand, { readonly kind: "finding" }>["decision"],
): "accept-finding" | "reject-finding" | "edit" {
  switch (decision) {
    case "accepted":
      return "accept-finding";
    case "rejected":
      return "reject-finding";
    case "deferred":
      return "edit";
    case "overridden":
      return "reject-finding";
    case "pending":
      return "edit";
  }
}
