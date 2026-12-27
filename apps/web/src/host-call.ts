import { ApiRequestError, describeError } from "@draft-loop/client-core/api-client";
import type { BridgeErrorCode } from "@draft-loop/ui/bridge";
import { HostBridgeError } from "@draft-loop/ui/native";

import { Refusal } from "./bridge-refusal.js";

export interface HostCallListeners {
  /**
   * Hears every refusal the API answers, with its own code, so the shell can show its plan,
   * consent and screening panels; the screens only get the port's code and the API's message.
   */
  readonly onRefusal?: (error: ApiRequestError, command: string) => void;
  /** Hears each command that succeeds, so the shell can drop a refusal a retry has resolved. */
  readonly onSucceeded?: (command: string) => void;
}

/** Runs one named action of the screens, and turns its failure into words they can show. */
export type HostCall = <Value>(command: string, work: () => Promise<Value>) => Promise<Value>;

export function apiErrorCode(status: number): BridgeErrorCode {
  if (status === 404) return "not-found";
  if (status === 401 || status === 403) return "permission-denied";
  return "operation-failed";
}

export function createHostCall({ onRefusal, onSucceeded }: HostCallListeners): HostCall {
  return async (command, work) => {
    try {
      const value = await work();
      onSucceeded?.(command);
      return value;
    } catch (error) {
      if (error instanceof Refusal) throw new HostBridgeError(error.code, error.message);
      if (error instanceof ApiRequestError) {
        onRefusal?.(error, command);
        throw new HostBridgeError(apiErrorCode(error.status), error.message);
      }
      throw new HostBridgeError("operation-failed", describeError(error));
    }
  };
}
