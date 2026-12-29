import type { CrossEncoder, TextEmbedder } from "@draft-loop/embeddings";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import type { CvSelection } from "@draft-loop/schemas/cv-selection";

import { checkEntriesAgainstJob, entryCheckMap } from "./cv-selection-entry-check.js";
import { CvSelectionStepError } from "./cv-selection-failure.js";
import { chooseCvSelection, type SelectionRequirement } from "./cv-selection-tiers.js";
import { matchRequirementsToLedger, usableLedgerChunks } from "./ledger-requirement-match.js";
import type { RequirementEvidenceMapUnavailableReason } from "./requirement-evidence-map.js";
import { buildRoleFrame } from "./role-frame.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

/*
 * A run's CV selection from its ledger (#3542): check every entry the CV may use against every
 * requirement of the job with the critic model (#4102), and choose tiers in the profile's role
 * frame. Retrieval only stands in for an entry no call answered for. A check that fails entirely
 * still gives a selection, marked ungraded in its reasons; an abort is rethrown. The selection
 * names entry ids only, those left unchecked included; the ledger keeps the words.
 */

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
  /** The checking calls' usage and cost; absent when no call was billed. */
  readonly billed?: Pick<ModelResponse<JsonObject>, "usage" | "cost">;
}

export async function computeCvSelection(
  request: ComputeCvSelectionRequest,
): Promise<ComputedCvSelection> {
  const requirements = request.requirements.map(({ id, text }) => ({ id, text }));
  const usable = usableLedgerChunks(request.ledger, request.facts);
  const check = await checkEntriesAgainstJob({
    entries: usable,
    requirements,
    call: request.call,
    signal: request.signal,
  });
  const { billed } = check;
  const unchecked = usable.filter(({ id }) => !check.checked.has(id)).map(({ id }) => id);
  const fallback =
    unchecked.length === 0
      ? undefined
      : await matchRequirementsToLedger({
          requirements,
          ledger: request.ledger,
          facts: request.facts,
          ...(request.embedder === undefined ? {} : { embedder: request.embedder }),
          ...(request.unavailableReason === undefined
            ? {}
            : { unavailableReason: request.unavailableReason }),
          ...(request.encoder === undefined ? {} : { encoder: request.encoder }),
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });
  let selection: CvSelection;
  try {
    selection = chooseCvSelection({
      ledger: request.ledger,
      usableEntryIds: usable.map(({ id }) => id),
      uncheckedEntryIds: unchecked,
      requirements: request.requirements.map(({ id, priority }) => ({ id, priority })),
      graded: entryCheckMap(check, requirements, fallback?.map),
      roleFrame: buildRoleFrame(request.facts),
      createdAt: request.createdAt,
    });
  } catch (error) {
    throw new CvSelectionStepError("choosing", error, billed);
  }
  return billed === undefined ? { selection } : { selection, billed };
}
