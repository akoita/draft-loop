import type { BenchRecord } from "./model-calls.js";

/* Reads a call's input, which reaches the bench as untyped JSON. */

/** The records of a list member, or none. */
export const records = (value: unknown): readonly BenchRecord[] =>
  Array.isArray(value) ? (value as BenchRecord[]) : [];

/** An object member, or an empty one. */
export const record = (value: unknown): BenchRecord =>
  typeof value === "object" && value !== null ? (value as BenchRecord) : {};

/** The passages a call sends, as records or, in the writing loop's short form, grouped by source. */
export const sentPassages = (value: unknown): readonly BenchRecord[] =>
  records(value).flatMap((entry) =>
    entry.passages === undefined
      ? [entry]
      : Object.entries(record(entry.passages)).map(([id, text]) => ({ id, text })),
  );
