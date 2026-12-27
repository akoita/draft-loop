import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import {
  type LedgerFieldView,
  maximumAskedLedgerGroups,
} from "@draft-loop/ui/accomplishment-ledger-contract";
import type { LedgerCapabilities } from "@draft-loop/ui/native";

import type { HostCall } from "./host-call.js";

type ApiView = ApiSchemas["AccomplishmentLedgerView"];
type ApiLedger = NonNullable<ApiView["ledger"]>;
type ApiEntry = ApiLedger["entries"][number];

type ApiField<Value extends string> =
  | { readonly basis: "quoted"; readonly value: Value; readonly excerpt: string }
  | { readonly basis: "stated" | "inferred"; readonly value: Value };

/** A field as the screen shows it: the value, and the evidence's or the candidate's words. */
function screenField<Value extends string>(field: ApiField<Value>): LedgerFieldView<Value> {
  switch (field.basis) {
    case "quoted":
      return { value: field.value, quote: field.excerpt };
    case "stated":
      return { value: field.value, stated: true };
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
    skills: entry.skills.map((skill) => screenField(skill)),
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

/** The accomplishment ledger (#3526) over `/profiles/{profileId}/ledger`. */
export function createLedger(client: ApiClient, call: HostCall): LedgerCapabilities {
  const build = (workspaceId: string, profileId: string, body: { readonly extend?: true }) =>
    call("ledger.build", async () => ({
      workspaceId,
      profileId,
      view: screenLedgerView(
        await client.call("POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger", {
          path: { workspaceId, profileId },
          body,
        }),
      ),
    }));
  return {
    getLedger: (workspaceId, profileId) =>
      call("ledger.get", async () => {
        try {
          const view = await client.call(
            "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger",
            { path: { workspaceId, profileId } },
          );
          return { workspaceId, profileId, view: screenLedgerView(view) };
        } catch (error) {
          // No ledger and no build yet: the screen offers to list them.
          if (error instanceof ApiRequestError && error.status === 404) {
            return { workspaceId, profileId, view: null };
          }
          throw error;
        }
      }),
    buildLedger: (workspaceId, profileId) => build(workspaceId, profileId, {}),
    extendLedger: (workspaceId, profileId) => build(workspaceId, profileId, { extend: true }),
    correctLedger: (workspaceId, profileId, baseVersion, corrections) =>
      call("ledger.correct", async () => ({
        workspaceId,
        profileId,
        view: screenLedgerView(
          await client.call(
            "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/corrections",
            {
              path: { workspaceId, profileId },
              body: { baseVersion, corrections: [...corrections] },
            },
          ),
        ),
      })),
    checkContradictions: (workspaceId, profileId, asked = [], focus) =>
      call("ledger.contradictions", async () => {
        const { ledgerVersion, checkedEntries, contradictions } = await client.call(
          "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/contradictions",
          {
            path: { workspaceId, profileId },
            body: {
              ...(asked.length === 0
                ? {}
                : { asked: asked.slice(-maximumAskedLedgerGroups).map((ids) => [...ids]) }),
              ...(focus === undefined ? {} : { focus }),
            },
          },
        );
        return { workspaceId, profileId, ledgerVersion, checkedEntries, contradictions };
      }),
  };
}
