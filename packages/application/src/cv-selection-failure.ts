import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { CvSelectionFailure } from "@draft-loop/schemas/run-record";

/*
 * What a failed CV selection leaves behind (#4032): the step that failed, the error's class name
 * and the bill of the grading already paid for. The run goes on without a selection, so its record
 * must say why, and the calls it paid for still count.
 */

type Bill = Pick<ModelResponse<JsonObject>, "usage" | "cost">;

/** An error of one step of the selection, with what the selection had spent by then. */
export class CvSelectionStepError extends Error {
  override readonly name = "CvSelectionStepError";

  constructor(
    readonly step: CvSelectionFailure["step"],
    cause: unknown,
    readonly billed?: Bill,
  ) {
    super(`The CV selection failed while ${step}.`, { cause });
  }
}

const className = (error: unknown): string => {
  const name = error instanceof Error ? error.name : "";
  return /^[A-Za-z][A-Za-z0-9_]{0,79}$/u.test(name) ? name : "UnknownError";
};

/** The content-free record of a failure in `step`, unless the error names its own step. */
export function cvSelectionFailure(
  step: CvSelectionFailure["step"],
  error: unknown,
): { readonly failure: CvSelectionFailure; readonly bill?: Bill } {
  if (!(error instanceof CvSelectionStepError)) {
    return { failure: { step, error: className(error) } };
  }
  return {
    failure: { step: error.step, error: className(error.cause) },
    ...(error.billed === undefined ? {} : { bill: error.billed }),
  };
}
