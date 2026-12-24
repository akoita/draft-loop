import { resolve } from "node:path";

import { createStorageRunStore } from "@draft-loop/orchestrator";
import type { CvSelectionTier } from "@draft-loop/schemas/cv-selection";
import {
  type CvSelectionAbsence,
  runCvSelectionRecordSchema,
} from "@draft-loop/schemas/run-record";
import type { AccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";

import { readWorkspace } from "./local.js";
import { storageFactory } from "./local-storage-factory.js";
import { cvSelectionEventType } from "./run-cv-selection.js";
import type { RunRecordCommand } from "./run-record-read.js";

/*
 * The run's CV selection as Run details shows it (#3546): each selected or cut entry with what it
 * says, from the immutable ledger version the selection names, and the role it belongs to. The
 * host turns requirement ids into their text. Reads only what the run and its ledger recorded.
 */

export interface RunCvSelectionDetailsItem {
  readonly entryId: string;
  readonly tier: CvSelectionTier;
  /** What the entry says was done; empty when the ledger version cannot be read. */
  readonly action: string;
  /** The role and employer the entry belongs to, as the profile names them; empty when unnamed. */
  readonly role: string;
  readonly supports: readonly string[];
  readonly partlySupports: readonly string[];
  readonly reason: string;
}

export type RunCvSelectionDetails =
  | {
      readonly status: "selected";
      readonly items: readonly RunCvSelectionDetailsItem[];
      readonly unansweredRequirementIds: readonly string[];
    }
  | { readonly status: "none"; readonly reason: CvSelectionAbsence };

export async function readRunCvSelection(
  command: RunRecordCommand,
): Promise<RunCvSelectionDetails | undefined> {
  const root = resolve(command.root);
  const config = await readWorkspace(root);
  const factory = storageFactory();
  if (factory.hasHistory !== undefined && !(await factory.hasHistory(root))) return undefined;
  const storage = await factory.open(root);
  try {
    const snapshot = await createStorageRunStore(storage).loadRun(command.runId);
    if (snapshot === undefined || snapshot.workspaceId !== config.id) return undefined;
    const event = await storage.auditEvents.findLatestAuditEvent({
      workspaceId: config.id,
      eventType: cvSelectionEventType,
      entityType: "run",
      entityId: snapshot.runId,
    });
    const recorded =
      event === undefined ? undefined : runCvSelectionRecordSchema.safeParse(event.payload).data;
    if (recorded === undefined) return undefined;
    if (recorded.status === "none") return { status: "none", reason: recorded.reason };
    const { selection } = recorded;
    const store = (storage as { readonly accomplishmentLedgers?: AccomplishmentLedgerStore })
      .accomplishmentLedgers;
    const ledger = await store
      ?.get(config.id, selection.ledger.id, selection.ledger.version)
      .catch(() => undefined);
    const actions = new Map((ledger?.entries ?? []).map(({ id, action }) => [id, action.value]));
    const roles = new Map(
      selection.roles.map(({ subjectId, role, employer }) => [
        subjectId,
        [role, employer].filter((part) => part !== undefined && part !== "").join(", "),
      ]),
    );
    const requirementIds = (
      answers: (typeof selection.items)[number]["answers"],
      support: string,
    ) =>
      answers
        .filter((answer) => answer.support === support)
        .map(({ requirementId }) => requirementId);
    return {
      status: "selected",
      items: selection.items.map((item) => ({
        entryId: item.entryId,
        tier: item.tier,
        action: actions.get(item.entryId) ?? "",
        role: roles.get(item.subjectId) ?? "",
        supports: requirementIds(item.answers, "supports"),
        partlySupports: requirementIds(item.answers, "partly-supports"),
        reason: item.reason,
      })),
      unansweredRequirementIds: [...selection.unansweredRequirementIds],
    };
  } finally {
    await storage.close();
  }
}
