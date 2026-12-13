/**
 * What the career profile can do with its accomplishment ledger (#3526), built from the capability
 * port only when the host offers both commands. A host without them shows no ledger.
 */
import {
  type LedgerCorrectionInput,
  type LedgerResult,
  maximumAskedLedgerGroups,
} from "./accomplishment-ledger-contract.js";
import type { BridgeResult, CapabilityPort } from "./bridge.js";
import type { LedgerContradictionsResult } from "./ledger-contradictions-contract.js";

export interface LedgerCapabilities {
  readonly getLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
  /** Queues a build of the newest reviewed profile version; counts as one model call. */
  readonly buildLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
  /** Queues a search for accomplishments the existing list misses; its entries stay. */
  readonly extendLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
  /** Saves the candidate's corrections as the next version; absent on a host without them. */
  readonly correctLedger?: (
    workspaceId: string,
    profileId: string,
    baseVersion: number,
    corrections: readonly LedgerCorrectionInput[],
  ) => Promise<LedgerResult>;
  /** Checks the list for contradictions with one model call; absent on a host without it. */
  readonly checkContradictions?: (
    workspaceId: string,
    profileId: string,
    /** Groups of entry ids already asked about: only new groups come back. */
    asked?: readonly (readonly string[])[],
    /** An entry id: only groups that hold this entry are looked for. */
    focus?: string,
  ) => Promise<LedgerContradictionsResult>;
}

export const ledgerCommands = ["ledger.get", "ledger.build"] as const;

export function createLedgerCapabilities(
  port: CapabilityPort,
  unwrap: <Value>(result: BridgeResult<Value>) => Value,
): LedgerCapabilities | undefined {
  if (!ledgerCommands.every((command) => port.hasCapability(command))) return undefined;
  return {
    getLedger: async (workspaceId, profileId) =>
      unwrap(await port.execute({ type: "ledger.get", input: { workspaceId, profileId } })),
    buildLedger: async (workspaceId, profileId) =>
      unwrap(await port.execute({ type: "ledger.build", input: { workspaceId, profileId } })),
    extendLedger: async (workspaceId, profileId) =>
      unwrap(
        await port.execute({
          type: "ledger.build",
          input: { workspaceId, profileId, extend: true },
        }),
      ),
    ...(port.hasCapability("ledger.correct")
      ? {
          correctLedger: async (
            workspaceId: string,
            profileId: string,
            baseVersion: number,
            corrections: readonly LedgerCorrectionInput[],
          ) =>
            unwrap(
              await port.execute({
                type: "ledger.correct",
                input: { workspaceId, profileId, baseVersion, corrections },
              }),
            ),
        }
      : {}),
    ...(port.hasCapability("ledger.contradictions")
      ? {
          checkContradictions: async (
            workspaceId: string,
            profileId: string,
            asked: readonly (readonly string[])[] = [],
            focus?: string,
          ) =>
            unwrap(
              await port.execute({
                type: "ledger.contradictions",
                input: {
                  workspaceId,
                  profileId,
                  ...(asked.length === 0 ? {} : { asked: asked.slice(-maximumAskedLedgerGroups) }),
                  ...(focus === undefined ? {} : { focus }),
                },
              }),
            ),
        }
      : {}),
  };
}
