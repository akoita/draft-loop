import { SettingsRow } from "@draft-loop/ui/settings-page";
import { t } from "@lingui/core/macro";
import { createContext, type ReactNode, useContext } from "react";

export interface AccountSettingsProps {
  /** The address the person signs in with. */
  readonly email?: string | undefined;
  /** The provider's page where the person sets up a passkey or an authenticator app. */
  readonly signInSecurity?: string | undefined;
  /** Opens the account page, whose danger zone holds the deletes. */
  readonly onAccount?: (() => void) | undefined;
}

/** The account group of Settings (#4040): the sign-in address and where to change the rest. */
export function AccountSettings({ email, signInSecurity, onAccount }: AccountSettingsProps) {
  return (
    <>
      {email === undefined ? null : <SettingsRow title={t`Signed in as`} detail={email} />}
      {signInSecurity === undefined ? null : (
        <SettingsRow
          title={t`Sign-in security`}
          detail={t`Set up a passkey or an authenticator app for the step after your password`}
        >
          <a
            className="button button-outline"
            href={signInSecurity}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t`Open`}
            <span className="sr-only"> {t`(opens in a new tab)`}</span>
          </a>
        </SettingsRow>
      )}
      {onAccount === undefined ? null : (
        <SettingsRow
          title={t`Your data`}
          detail={t`Download everything you stored here, or delete it.`}
        >
          <button className="button button-outline" type="button" onClick={onAccount}>
            {t`Open`}
          </button>
        </SettingsRow>
      )}
    </>
  );
}

/** The account group the signed-in shell gives the record's Settings page. */
export const AccountSettingsContext = createContext<ReactNode>(null);

export function AccountSettingsSlot() {
  return useContext(AccountSettingsContext);
}
