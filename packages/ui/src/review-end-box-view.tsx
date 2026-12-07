import { t } from "@lingui/core/macro";
/**
 * The "What now" box at the end of a CV review on the simple path (#3637). It takes the place of
 * the validation banner and the screen hint; the model is `review-end-box.ts`. It reuses the
 * Career profile's What now look.
 */
import { type ReviewEndBox, reviewEndBoxText } from "./review-end-box.js";

export function ReviewEndBoxView({
  box,
  downloads,
  busy,
  disabled,
  onAction,
}: {
  readonly box: ReviewEndBox;
  readonly downloads: boolean;
  readonly busy: boolean;
  /** True when the action cannot run now, as while an edit waits to be saved. */
  readonly disabled: boolean;
  readonly onAction: () => void;
}) {
  const text = reviewEndBoxText(box, downloads);
  return (
    <section
      className={`profile-finish review-end-box review-end-${box.kind}`}
      aria-label={t`What now`}
      role="status"
      aria-live="polite"
    >
      <p className="profile-finish-kicker">{t`What now`}</p>
      <h2 className="review-end-title">{text.title}</h2>
      <p className="profile-finish-detail">{text.detail}</p>
      {text.action === null ? null : (
        <div className="profile-finish-actions">
          <button
            className="button button-primary"
            type="button"
            disabled={busy || disabled}
            onClick={onAction}
          >
            {busy && box.kind === "ready" ? t`Approving…` : text.action}
          </button>
        </div>
      )}
      {text.effect === null ? null : <p className="profile-finish-effect">{text.effect}</p>}
    </section>
  );
}
