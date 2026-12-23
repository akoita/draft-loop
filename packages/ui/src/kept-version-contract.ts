/** Which version a review kept over a later one, and the blocking findings each one left (#4007). */
export interface KeptVersionView {
  readonly version: number;
  readonly blockingFindings: number;
  readonly passedOverVersion: number;
  readonly passedOverBlockingFindings: number;
}

const keys = [
  "version",
  "blockingFindings",
  "passedOverVersion",
  "passedOverBlockingFindings",
] as const;

/** Whether a host's value is a kept-version view, or none. */
export function isKeptVersionInput(value: unknown): value is KeptVersionView | null | undefined {
  if (value === undefined || value === null) return true;
  if (typeof value !== "object" || Object.keys(value).length !== keys.length) return false;
  return keys.every((key) => {
    const count = (value as Record<string, unknown>)[key];
    return Number.isSafeInteger(count) && (count as number) >= 0;
  });
}
