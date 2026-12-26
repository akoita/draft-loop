import type { JsonObject, ModelResponse } from "@draft-loop/providers";

import { mapWithBoundedConcurrency } from "./bounded-concurrency.js";
import { billedUsageOf, withEarlierBill } from "./response-execution.js";

/** Stops the remaining slices after the critique failed; it never reaches a caller. */
const critiqueFailed = Symbol("critique failed");

/**
 * Sends the critique while the omission check's slices are read (#4131). Neither needs the other's
 * answer. The first slices start first, and the call cost guard makes any call that does not fit
 * wait for those in flight, so a run's budget admits the same calls as one after the other.
 *
 * After a failure no new call starts, the calls in flight finish so their bill is counted, and the
 * first failure is thrown. `checkSlice` counts its own bill; a critique that is not returned adds
 * its bill to the error.
 */
export async function criticCallsTogether<Slice, Checked>(input: {
  readonly slices: readonly Slice[];
  readonly sliceConcurrency: number;
  readonly checkSlice: (slice: Slice) => Promise<Checked>;
  readonly critique: () => Promise<ModelResponse<JsonObject>>;
}): Promise<{ readonly checked: Checked[]; readonly response: ModelResponse<JsonObject> }> {
  let first: { readonly error: unknown; readonly call: "check" | "critique" } | undefined;
  const failing = (call: "check" | "critique") => (error: unknown) => {
    first ??= { error, call };
    throw error;
  };
  const [checks, critique] = await Promise.allSettled([
    mapWithBoundedConcurrency(input.slices, input.sliceConcurrency, async (slice) => {
      if (first?.call === "critique") throw critiqueFailed;
      return input.checkSlice(slice).catch(failing("check"));
    }),
    input.critique().catch(failing("critique")),
  ]);
  if (checks.status === "fulfilled" && critique.status === "fulfilled") {
    return { checked: checks.value, response: critique.value };
  }
  if (first?.call === "critique") {
    throw withEarlierBill(
      first.error,
      checks.status === "rejected" ? billedUsageOf(checks.reason) : undefined,
    );
  }
  throw withEarlierBill(
    first?.error,
    critique.status === "fulfilled"
      ? { usage: critique.value.usage, cost: critique.value.cost }
      : billedUsageOf(critique.reason),
  );
}
