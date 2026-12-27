/**
 * The reviewed inputs a run recorded when it started, as the review state carries them.
 *
 * The host reads the requirements brief and career profile version from the run's own context
 * snapshot, so run comparison can say whether two runs shared them instead of guessing from the
 * workspace's current selection. A run started from raw job text records no brief, which reads as
 * `brief: null`; a run with no recorded context at all carries no `runInputs`.
 */

export interface RunBriefView {
  readonly briefId: string;
  readonly version: number;
}

export interface RunProfileView {
  readonly profileId: string;
  readonly version: number;
}

export interface RunInputsView {
  /** The reviewed brief the run used; null when it was started from raw job text. */
  readonly brief: RunBriefView | null;
  /** The reviewed career profile version the run used; null when it recorded none. */
  readonly profile: RunProfileView | null;
  /**
   * Whether the run's author prompt can take directions with Request revision; absent when the
   * host did not say, which leaves the field offered (the application still refuses).
   */
  readonly authorDirections?: boolean;
}
