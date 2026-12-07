import { t } from "@lingui/core/macro";
/**
 * The "What now" box of the Career profile review (#3593): one sentence on where the review
 * stands, one primary action that finishes it, and what that action does. The model is
 * `profile-review-finish.ts`.
 */
import type { ProfileFinish } from "./profile-review-finish.js";

export function ProfileFinishBox({
  finish,
  busy,
  onFinish,
  onSaveForLater,
  onShowPoints,
}: {
  readonly finish: ProfileFinish;
  readonly busy: boolean;
  readonly onFinish: () => void;
  /** Saves edits without finishing; offered only while the draft has unsaved changes. */
  readonly onSaveForLater?: (() => void) | undefined;
  /** Scrolls to the points; offered only while some are unanswered. */
  readonly onShowPoints?: (() => void) | undefined;
}) {
  if (finish.kind === "reviewed") return null;
  return (
    <section className="profile-finish" aria-label={t`What now`}>
      <p className="profile-finish-kicker">{t`What now`}</p>
      <p className="profile-finish-detail">{finish.detail}</p>
      {finish.kind === "unavailable" ? null : (
        <>
          <div className="profile-finish-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={busy || !finish.canFinish}
              onClick={onFinish}
            >
              {busy ? t`Finishing…` : finish.actionLabel}
            </button>
            {onShowPoints === undefined || finish.openCount === 0 ? null : (
              <button className="button button-quiet" type="button" onClick={onShowPoints}>
                {t`Look at the issues`}
              </button>
            )}
            {onSaveForLater === undefined || !finish.changed ? null : (
              <button
                className="button button-quiet"
                type="button"
                disabled={busy}
                onClick={onSaveForLater}
              >
                {t`Save for later`}
              </button>
            )}
          </div>
          <p className="profile-finish-effect">{finish.effect}</p>
        </>
      )}
    </section>
  );
}
