/**
 * What the career profile can do with its accomplishment ledger (#3526), built from the capability
 * port only when the host offers both commands. A host without them shows no ledger.
 */
import type { LedgerResult } from "./accomplishment-ledger-contract.js";
import type { BridgeResult, CapabilityPort } from "./bridge.js";

export interface LedgerCapabilities {
  readonly getLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
  /** Queues a build of the newest reviewed profile version; counts as one model call. */
  readonly buildLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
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
  };
}
