/** Which version a review kept over a later one, and the blocking findings each one left (#4007). */
export interface KeptVersionView {
  readonly version: number;
  readonly blockingFindings: number;
  readonly passedOverVersion: number;
  readonly passedOverBlockingFindings: number;
}
