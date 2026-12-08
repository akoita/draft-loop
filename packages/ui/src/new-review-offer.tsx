import { t } from "@lingui/core/macro";

import { modelDisplayName } from "./model-profile-presentation.js";

/**
 * Starting again once a CV is approved (#3664), or when the run waits for approval with a
 * version no critique finished: the button sits on the application, not only in
 * Run details, and names the pair the new review will use, so a changed account setting is seen
 * before the run starts. The start confirmation that follows offers the model settings.
 */
export function NewReviewOffer({
  author,
  critic,
  disabled,
  pending,
  blockedReason,
  uncheckedVersion = null,
  onStart,
}: {
  readonly author: string;
  readonly critic: string;
  readonly disabled: boolean;
  readonly pending: boolean;
  readonly blockedReason: string | null;
  /** Set when the run waits for approval with a version no critique finished: the way on. */
  readonly uncheckedVersion?: number | null;
  readonly onStart: () => void;
}) {
  const pair = `${modelDisplayName(author)} → ${modelDisplayName(critic)}`;
  return (
    <div className="new-review-offer">
      <button
        className={uncheckedVersion === null ? "button button-outline" : "button button-primary"}
        type="button"
        disabled={disabled}
        onClick={onStart}
      >
        {pending ? t`Starting…` : t`Start a new review`}
      </button>
      <span className="field-hint">
        {uncheckedVersion === null
          ? t`Uses ${pair}. Your approved CV and its export are kept.`
          : t`The review ended before version ${uncheckedVersion} was checked, so it cannot be approved. A new review uses ${pair}; this run stays in the history.`}
      </span>
      {blockedReason === null ? null : <span className="field-hint">{blockedReason}</span>}
    </div>
  );
}
