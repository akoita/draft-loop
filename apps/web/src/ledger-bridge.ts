import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import type { BridgeCommand } from "@draft-loop/ui/bridge";

/** The accomplishment ledger commands the hosted service serves (#3526). */
export const hostedLedgerCapabilities = [
  "ledger.get",
  "ledger.build",
  "ledger.correct",
  "ledger.contradictions",
] as const;

type LedgerCommandType = (typeof hostedLedgerCapabilities)[number];
export type LedgerCommand = Extract<BridgeCommand, { type: LedgerCommandType }>;

export function isLedgerCommand(command: BridgeCommand): command is LedgerCommand {
  return (hostedLedgerCapabilities as readonly string[]).includes(command.type);
}

type ApiView = ApiSchemas["AccomplishmentLedgerView"];
type ApiLedger = NonNullable<ApiView["ledger"]>;
type ApiEntry = ApiLedger["entries"][number];
type ApiField = ApiEntry["action"] | ApiEntry["part"];

/** A field as the screen shows it: the value, and the evidence's or the candidate's words. */
function screenField(field: ApiField) {
  switch (field.basis) {
    case "quoted":
      return { value: field.value, quote: field.excerpt };
    case "stated":
      return { value: field.value, stated: true as const };
    case "inferred":
      return { value: field.value };
  }
}

function optional(field: ApiEntry["scale"]) {
  return field === null || field === undefined ? undefined : screenField(field);
}

function screenEntry(entry: ApiEntry, repeated: ReadonlySet<string>) {
  const scale = optional(entry.scale);
  const outcome = optional(entry.outcome);
  const consequence = optional(entry.consequence);
  return {
    id: entry.id,
    subjectId: entry.subjectId,
    roleFactIds: entry.roleFactIds,
    action: screenField(entry.action),
    part: screenField(entry.part),
    ...(scale === undefined ? {} : { scale }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(consequence === undefined ? {} : { consequence }),
    skills: entry.skills.map(screenField),
    strength: entry.strength,
    ...(repeated.has(entry.id) ? { repeated: true as const } : {}),
    ...(entry.review === undefined
      ? {}
      : {
          review: {
            wrong: entry.review.wrong,
            ...(entry.review.usage === undefined ? {} : { usage: entry.review.usage }),
          },
        }),
  };
}

/** Only what the screen shows crosses: sources and inference bases stay behind. */
export function screenLedgerView(view: ApiView) {
  const ledger = view.ledger;
  const repeated = new Set(view.repeatedEntryIds ?? []);
  return {
    ...(ledger === undefined
      ? {}
      : {
          ledger: {
            version: ledger.version,
            profileVersion: ledger.profile.version,
            createdAt: ledger.createdAt,
            entries: ledger.entries.map((entry) => screenEntry(entry, repeated)),
            patterns: ledger.patterns.map((pattern) => ({
              id: pattern.id,
              kind: pattern.kind,
              text: pattern.text,
              entryIds: pattern.entryIds,
            })),
          },
        }),
    stale: view.stale,
    ...(view.reviewedVersion === undefined ? {} : { reviewedVersion: view.reviewedVersion }),
    ...(view.build === undefined ? {} : { build: view.build }),
  };
}

/** Answers the ledger commands over `/profiles/{profileId}/ledger`. */
export function createLedgerAnswers(client: ApiClient) {
  return async (command: LedgerCommand): Promise<unknown> => {
    const { workspaceId, profileId } = command.input;
    const path = { workspaceId, profileId };
    if (command.type === "ledger.contradictions") {
      const found = await client.call(
        "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/contradictions",
        {
          path,
          body: {
            ...(command.input.asked === undefined
              ? {}
              : { asked: command.input.asked.map((ids) => [...ids]) }),
            ...(command.input.focus === undefined ? {} : { focus: command.input.focus }),
          },
        },
      );
      return {
        workspaceId,
        profileId,
        ledgerVersion: found.ledgerVersion,
        checkedEntries: found.checkedEntries,
        contradictions: found.contradictions,
      };
    }
    if (command.type === "ledger.correct") {
      const { baseVersion, corrections } = command.input;
      const view = await client.call(
        "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/corrections",
        { path, body: { baseVersion, corrections: [...corrections] } },
      );
      return { workspaceId, profileId, view: screenLedgerView(view) };
    }
    if (command.type === "ledger.build") {
      const view = await client.call(
        "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger",
        { path, body: command.input.extend === true ? { extend: true } : {} },
      );
      return { workspaceId, profileId, view: screenLedgerView(view) };
    }
    try {
      const view = await client.call(
        "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger",
        { path },
      );
      return { workspaceId, profileId, view: screenLedgerView(view) };
    } catch (error) {
      // No ledger and no build yet: the screen offers to list them.
      if (error instanceof ApiRequestError && error.status === 404) {
        return { workspaceId, profileId, view: null };
      }
      throw error;
    }
  };
}
