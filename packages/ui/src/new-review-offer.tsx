import { t } from "@lingui/core/macro";

import { modelDisplayName } from "./model-profile-presentation.js";

/**
 * Starting again once a CV is approved (#3664): the button sits on the application, not only in
 * Run details, and names the pair the new review will use, so a changed account setting is seen
 * before the run starts. The start confirmation that follows offers the model settings.
 */
export function NewReviewOffer({
  author,
  critic,
  disabled,
  pending,
  blockedReason,
  onStart,
}: {
  readonly author: string;
  readonly critic: string;
  readonly disabled: boolean;
  readonly pending: boolean;
  readonly blockedReason: string | null;
  readonly onStart: () => void;
}) {
  return (
    <div className="new-review-offer">
      <button className="button button-outline" type="button" disabled={disabled} onClick={onStart}>
        {pending ? t`Starting…` : t`Start a new review`}
      </button>
      <span className="field-hint">
        {t`Uses ${modelDisplayName(author)} → ${modelDisplayName(critic)}. Your approved CV and its export are kept.`}
      </span>
      {blockedReason === null ? null : <span className="field-hint">{blockedReason}</span>}
    </div>
  );
}
