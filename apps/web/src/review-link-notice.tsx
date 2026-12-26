import { t } from "@lingui/core/macro";
import { createContext, useContext } from "react";

/** Who is signed in and how to leave for another account; null where there are no accounts. */
export interface SwitchAccount {
  readonly email: string | undefined;
  readonly signOut: () => void;
}

export const SwitchAccountContext = createContext<SwitchAccount | null>(null);

export interface ReviewLinkNoticeProps {
  /** Keeps the linked run through the sign-in that follows, so the link is tried again. */
  readonly onKeepLink: () => void;
  readonly onDismiss: () => void;
}

/**
 * The approval email's link named a review this account cannot open. The email may belong to
 * another of the person's accounts, so the notice names the one in use and offers to switch. It
 * never says whether the review exists.
 */
export function ReviewLinkNotice({ onKeepLink, onDismiss }: ReviewLinkNoticeProps) {
  const account = useContext(SwitchAccountContext);
  const email = account?.email;
  return (
    <div className="notice" role="alert">
      <p>
        <strong>{t`The review in your link can't be opened from this account.`}</strong>
      </p>
      {account === null ? null : (
        <p>
          {email === undefined
            ? t`If the email was sent to another address, sign in with that account and your link is tried again.`
            : t`You are signed in as ${email}. If the email was sent to another address, sign in with that account and your link is tried again.`}
        </p>
      )}
      <div className="notice-actions">
        {account === null ? null : (
          <button
            type="button"
            onClick={() => {
              onKeepLink();
              account.signOut();
            }}
          >{t`Switch account`}</button>
        )}
        <button type="button" className="secondary" onClick={onDismiss}>{t`Dismiss`}</button>
      </div>
    </div>
  );
}
