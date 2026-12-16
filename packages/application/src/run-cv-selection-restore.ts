import type { ContextSnapshot } from "@draft-loop/domain";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import type { CvSelection } from "@draft-loop/schemas/cv-selection";
import { runCvSelectionRecordSchema } from "@draft-loop/schemas/run-record";
import type { AuditTrailStoragePort } from "@draft-loop/storage";
import type { AccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import type { PlanSelectionSource } from "./application-plan-selection-input.js";

import {
  type AuthorCvSelection,
  authorCvSelection,
  keptEntries,
  type LedgerOmissionEntry,
  ledgerOmissionEntries,
  type MustIncludeEntry,
  mustIncludeEntries,
} from "./cv-selection-author-input.js";
import { type SelectionFill, selectionFills } from "./cv-selection-fill.js";
import { ledgerEntryUsableOnCv } from "./ledger-requirement-match.js";

/*
 * A resumed run's CV selection (#3786). The selection step keeps the writer's view, the
 * must-include and kept entries and the omission entries in process memory, so a worker that
 * restarts after planning had none of them and the run went on as if it never selected. This
 * reads the run's own recorded selection back, with the exact ledger version it names, without a
 * grading call. A newer ledger version never replaces the pinned one; an entry a later correction
 * of the same profile version restricts is dropped and the restore says it is degraded.
 */

export const cvSelectionRestoreEventType = "run.cv-selection-restore";

/** The selection's derived inputs for the writer, the presence checks and the critic. */
export interface CvSelectionInputs {
  readonly author?: AuthorCvSelection;
  readonly mustInclude: readonly MustIncludeEntry[];
  readonly kept: readonly MustIncludeEntry[];
  /** The must-include entries with what adding one to a draft needs (#3891). */
  readonly fills: readonly SelectionFill[];
  readonly ledgerEntries: readonly LedgerOmissionEntry[];
  /** What the plan's view of the selection is projected from (#3792). */
  readonly plan?: PlanSelectionSource;
}

/** Why a recorded selection could not be restored in full; content-free. */
export type CvSelectionRestoreDegradedReason =
  | "unreadable-record"
  | "ledger-missing"
  | "profile-mismatch"
  | "entries-restricted";

export type CvSelectionRestore =
  /** The run recorded no selection, or recorded that it had none. */
  | { readonly status: "none" }
  | { readonly status: "restored"; readonly inputs: CvSelectionInputs }
  | {
      readonly status: "degraded";
      readonly reason: CvSelectionRestoreDegradedReason;
      /** The inputs still safe to use, when some entries were dropped. */
      readonly inputs?: CvSelectionInputs;
    };

export interface CvSelectionRestoreDependencies {
  readonly workspaceId: string;
  readonly context: Pick<ContextSnapshot, "candidateProfileReference">;
  readonly auditEvents: Pick<AuditTrailStoragePort["auditEvents"], "findLatestAuditEvent">;
  readonly ledgers: AccomplishmentLedgerStore;
  /** The pinned profile's facts, so a restored selection can still cite its fills (#3895). */
  readonly loadFacts?: () => Promise<readonly unknown[]>;
}

/** The writer, presence and omission inputs of a selection over its pinned ledger's entries. */
export function cvSelectionInputs(
  selection: CvSelection,
  entries: readonly AccomplishmentLedgerEntry[],
  /** The pinned profile's facts, which an inferred entry's evidence reads from; none when unread. */
  facts: readonly unknown[] = [],
): CvSelectionInputs {
  const author = authorCvSelection(selection, entries);
  return {
    ...(author === undefined ? {} : { author }),
    mustInclude: mustIncludeEntries(selection, entries),
    kept: keptEntries(selection, entries),
    fills: selectionFills(selection, entries, facts),
    ledgerEntries: ledgerOmissionEntries(selection, entries.filter(ledgerEntryUsableOnCv)),
    plan: { selection, entries: entries.filter(ledgerEntryUsableOnCv) },
  };
}

/** Reads the run's recorded selection back from the ledger version it pinned; never grades. */
export async function restoreCvSelection(
  deps: CvSelectionRestoreDependencies,
  runId: string,
): Promise<CvSelectionRestore> {
  const event = await deps.auditEvents.findLatestAuditEvent({
    workspaceId: deps.workspaceId,
    eventType: "run.cv-selection",
    entityType: "run",
    entityId: runId,
  });
  if (event === undefined) return { status: "none" };
  const parsed = runCvSelectionRecordSchema.safeParse(event.payload);
  if (!parsed.success) return { status: "degraded", reason: "unreadable-record" };
  if (parsed.data.status === "none") return { status: "none" };
  const { selection } = parsed.data;
  const ledger = await deps.ledgers.get(
    deps.workspaceId,
    selection.ledger.id,
    selection.ledger.version,
  );
  if (ledger === undefined) return { status: "degraded", reason: "ledger-missing" };
  const reference = deps.context.candidateProfileReference;
  if (
    reference === undefined ||
    ledger.profile.id !== reference.profileId ||
    ledger.profile.version !== reference.version ||
    ledger.profile.checksum !== reference.checksum
  ) {
    return { status: "degraded", reason: "profile-mismatch" };
  }
  // A correction of the same profile version may restrict an entry since the selection was made.
  const newest = await deps.ledgers.forProfileVersion(
    deps.workspaceId,
    reference.profileId,
    reference.version,
  );
  const restricted = new Set(
    (newest === undefined || newest.version === ledger.version ? [] : newest.entries)
      .filter((entry) => !ledgerEntryUsableOnCv(entry))
      .map(({ id }) => id),
  );
  const usable = ledger.entries.filter((entry) => !restricted.has(entry.id));
  // A failed read only leaves the fills without evidence; the selection itself is restored.
  const facts = (await deps.loadFacts?.().catch(() => undefined)) ?? [];
  const inputs = cvSelectionInputs(selection, usable, facts);
  const dropped = selection.items.some(
    (item) => item.tier !== "cut" && restricted.has(item.entryId),
  );
  return dropped
    ? { status: "degraded", reason: "entries-restricted", inputs }
    : { status: "restored", inputs };
}
