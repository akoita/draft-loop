import type { CrossEncoder, TextEmbedder } from "@draft-loop/embeddings";
import { addBilledUsage, type JsonObject, type ModelResponse } from "@draft-loop/providers";
import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import type { CvSelection } from "@draft-loop/schemas/cv-selection";

import { selectionBreadthPass } from "./cv-selection-breadth.js";
import { CvSelectionStepError } from "./cv-selection-failure.js";
import { gradeSelectionMatches } from "./cv-selection-grade-batches.js";
import { chooseCvSelection, type SelectionRequirement } from "./cv-selection-tiers.js";
import { matchRequirementsToLedger } from "./ledger-requirement-match.js";
import { applyRequirementEvidenceGrades } from "./requirement-evidence-grade.js";
import type { RequirementEvidenceMapUnavailableReason } from "./requirement-evidence-map.js";
import { buildRoleFrame } from "./role-frame.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

/*
 * A run's CV selection from its ledger (#3542): match the job's requirements to the entries the
 * CV may use, grade every pair with the evidence grader, and choose tiers in the profile's
 * role frame. Grading that fails entirely still gives a selection, marked ungraded in its reasons;
 * an abort is rethrown. The selection names entry ids only; the ledger keeps the words.
 */

/**
 * Entries retrieval offers the grader for each requirement (#4016). The evidence map's own limit
 * suits passages; a ledger holds several hundred short entries, and an entry the grader never
 * reads is cut as answering nothing.
 */
export const ledgerCandidatesPerRequirement = 20;

export interface ComputeCvSelectionRequest {
  readonly ledger: Pick<AccomplishmentLedger, "id" | "version" | "entries">;
  readonly requirements: readonly (SelectionRequirement & { readonly text: string })[];
  /** The pinned profile's facts; the role frame is read from them. */
  readonly facts: Parameters<typeof buildRoleFrame>[0];
  readonly call: GradeCall;
  readonly createdAt: string;
  readonly embedder?: TextEmbedder;
  readonly unavailableReason?: RequirementEvidenceMapUnavailableReason;
  readonly encoder?: CrossEncoder;
  readonly signal?: AbortSignal;
}

export interface ComputedCvSelection {
  readonly selection: CvSelection;
  /** The grading call's usage and cost; absent when no call was billed. */
  readonly billed?: Pick<ModelResponse<JsonObject>, "usage" | "cost">;
}

export async function computeCvSelection(
  request: ComputeCvSelectionRequest,
): Promise<ComputedCvSelection> {
  const requirements = request.requirements.map(({ id, text }) => ({ id, text }));
  const match = await matchRequirementsToLedger({
    requirements,
    ledger: request.ledger,
    limit: ledgerCandidatesPerRequirement,
    ...(request.embedder === undefined ? {} : { embedder: request.embedder }),
    ...(request.unavailableReason === undefined
      ? {}
      : { unavailableReason: request.unavailableReason }),
    ...(request.encoder === undefined ? {} : { encoder: request.encoder }),
    ...(request.signal === undefined ? {} : { signal: request.signal }),
  });
  const hasPairs = match.map.entries.some(({ candidates }) => candidates.length > 0);
  let graded = applyRequirementEvidenceGrades(match.map, []);
  let billed: ComputedCvSelection["billed"];
  if (hasPairs) {
    // Every requirement's candidates are graded, over more than one call when they need it.
    const batches = await gradeSelectionMatches({
      map: match.map,
      requirements,
      eligible: match.eligible,
      call: request.call,
      signal: request.signal,
    });
    billed = batches.billed;
    graded = applyRequirementEvidenceGrades(match.map, batches.answers);
  }
  // Entries no requirement matched get one look against the critical requirements (#3567).
  const breadth = await selectionBreadthPass({
    graded,
    usableEntryIds: match.usableEntryIds,
    eligible: match.eligible,
    requirements: request.requirements,
    call: request.call,
    signal: request.signal,
  });
  graded = breadth.graded;
  if (breadth.billed !== undefined) billed = addBilledUsage(billed, breadth.billed);
  let selection: CvSelection;
  try {
    selection = chooseCvSelection({
      ledger: request.ledger,
      usableEntryIds: match.usableEntryIds,
      requirements: request.requirements.map(({ id, priority }) => ({ id, priority })),
      graded,
      roleFrame: buildRoleFrame(request.facts),
      createdAt: request.createdAt,
    });
  } catch (error) {
    throw new CvSelectionStepError("choosing", error, billed);
  }
  return billed === undefined ? { selection } : { selection, billed };
}
