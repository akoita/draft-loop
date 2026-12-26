import { t } from "@lingui/core/macro";
/**
 * The "What now" box at the end of a CV review on the simple path (#3637). It takes the place of
 * the validation banner and the screen hint; the model is `review-end-box.ts`. It reuses the
 * Career profile's What now look.
 */
import { useState } from "react";
import {
  type ReviewEndBox,
  reviewEndBoxText,
  reviewEndCostLabel,
  reviewEndedChoices,
  reviewEndGapsHeading,
} from "./review-end-box.js";

/** A job ad's own words with a full stop, unless they already end a sentence. */
const asSentence = (words: string): string => (/[.!?…:;]$/u.test(words) ? words : `${words}.`);

/** Starting a new review from the ended box, as Run details offers it. */
export interface ReviewEndNewReview {
  readonly disabled: boolean;
  readonly pending: boolean;
  /** Why starting is not possible yet; shown under the buttons. */
  readonly blockedReason: string | null;
  readonly onStart: () => void;
}

export function ReviewEndBoxView({
  box,
  downloads,
  busy,
  disabled,
  onAction,
  newReview = null,
  checkReasons = [],
  setAside = null,
}: {
  readonly box: ReviewEndBox;
  readonly downloads: boolean;
  readonly busy: boolean;
  /** True when the action cannot run now, as while an edit waits to be saved. */
  readonly disabled: boolean;
  readonly onAction: () => void;
  /** For an ended review: start a new one. Null where no new review can start here. */
  readonly newReview?: ReviewEndNewReview | null;
  /** For the checks box: what still fails, in the checks' own words, folded under Details. */
  readonly checkReasons?: readonly string[];
  /**
   * The host's record of Leave it as it is (#3687), so every screen agrees; null keeps the choice
   * on this page only.
   */
  readonly setAside?: {
    readonly value: boolean;
    readonly onChange: (aside: boolean) => void;
  } | null;
}) {
  const [leftHere, setLeftHere] = useState(false);
  const left = setAside === null ? leftHere : setAside.value;
  const setLeft = (aside: boolean): void => {
    if (setAside === null) setLeftHere(aside);
    else setAside.onChange(aside);
  };
  const text = reviewEndBoxText(box, downloads);
  if (box.kind === "ended" && left) {
    return (
      <section
        className="profile-finish review-end-box review-end-left"
        aria-label={t`What now`}
        role="status"
      >
        <p className="profile-finish-detail">{reviewEndedChoices.left()}</p>
        <div className="profile-finish-actions">
          <button className="button button-quiet" type="button" onClick={() => setLeft(false)}>
            {reviewEndedChoices.showChoices()}
          </button>
        </div>
      </section>
    );
  }
  const gapsHeading = reviewEndGapsHeading(box);
  return (
    <section
      className={`profile-finish review-end-box review-end-${box.kind}${box.kind === "ended" ? "" : " review-end-strip"}`}
      aria-label={t`What now`}
      role="status"
      aria-live="polite"
    >
      <p className="profile-finish-kicker">{t`What now`}</p>
      <h2 className="review-end-title">{text.title}</h2>
      <p className="profile-finish-detail">{text.detail}</p>
      {box.kind === "ended" ? (
        <>
          <div className="profile-finish-actions">
            {text.action === null ? null : (
              <button
                className="button button-primary"
                type="button"
                disabled={busy || disabled}
                onClick={onAction}
              >
                {text.action}
              </button>
            )}
            {text.action === null ? null : (
              <span className="review-end-cost review-end-cost-free">
                {reviewEndCostLabel("free")}
              </span>
            )}
            {newReview === null ? null : (
              <>
                <button
                  className={`button ${text.action === null ? "button-primary" : "button-secondary"}`}
                  type="button"
                  disabled={newReview.disabled}
                  onClick={newReview.onStart}
                >
                  {newReview.pending ? t`Starting new review…` : reviewEndedChoices.newReview()}
                </button>
                <span className="review-end-cost">{reviewEndCostLabel("paid")}</span>
              </>
            )}
            <button className="button button-quiet" type="button" onClick={() => setLeft(true)}>
              {reviewEndedChoices.leave()}
            </button>
          </div>
          {newReview === null ? null : (
            <p className="profile-finish-effect">
              {newReview.blockedReason ?? reviewEndedChoices.newReviewEffect()}
            </p>
          )}
        </>
      ) : text.action === null ? null : (
        <>
          <div className="profile-finish-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={busy || disabled}
              onClick={onAction}
            >
              {busy && (box.kind === "ready" || box.kind === "checks")
                ? t`Approving…`
                : text.action}
            </button>
            {/* A run that can take no more revisions offers a new review beside the points (#3699). */}
            {newReview === null ? null : (
              <>
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={newReview.disabled}
                  onClick={newReview.onStart}
                >
                  {newReview.pending ? t`Starting new review…` : reviewEndedChoices.newReview()}
                </button>
                <span className="review-end-cost">{reviewEndCostLabel("paid")}</span>
              </>
            )}
          </div>
          {newReview === null ? null : (
            <p className="profile-finish-effect">
              {newReview.blockedReason ?? reviewEndedChoices.newReviewEffect()}
            </p>
          )}
        </>
      )}
      {text.effect === null ? null : <p className="profile-finish-effect">{text.effect}</p>}
      {box.kind !== "checks" || checkReasons.length === 0 ? null : (
        <details className="review-end-reasons">
          <summary>{t`What the checks found`}</summary>
          <ul>
            {checkReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </details>
      )}
      {gapsHeading === null || (box.kind !== "ready" && box.kind !== "points") ? null : (
        <div className="review-end-gaps">
          <h3>{gapsHeading}</h3>
          <ul>
            {box.gaps.map((gap) => (
              <li key={gap.id}>
                <strong>{t`The job asks:`}</strong> {asSentence(gap.requirement)}{" "}
                <strong>{t`Your documents don't show it yet.`}</strong>
              </li>
            ))}
          </ul>
          <p className="profile-finish-effect">{t`Few candidates meet every requirement. If you do have this, add it to Career evidence before your next review; otherwise prepare to talk about it in the interview.`}</p>
        </div>
      )}
    </section>
  );
}
