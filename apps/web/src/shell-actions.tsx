import { ScreenLanguageMenu } from "@draft-loop/ui/screen-language";
import { HeaderThemeToggle } from "@draft-loop/ui/theme";
import { t } from "@lingui/core/macro";
import { createContext, type ReactNode, useContext } from "react";

export type Health = "checking" | "serving" | "unreachable";

const healthLabels = (): Readonly<Record<Health, string>> => ({
  checking: t`Checking the service`,
  serving: t`Service is up`,
  unreachable: t`Briefly unavailable`,
});

/**
 * The shell's own actions, the service status and sign-out, drawn in the shared screens' header
 * where the desktop has Close workspace (#1933), or above a screen that has no such header.
 */
export const ShellActionsContext = createContext<ReactNode>(null);

/** The service's health as a small dot and a short label. */
export function ServiceStatus({ health }: { readonly health: Health }) {
  return (
    <span className={`service-status service-${health}`} role="status">
      <span className="service-dot" aria-hidden="true" />
      {healthLabels()[health]}
    </span>
  );
}

/** The strip at the top of the page while the service cannot be reached: it says that passes. */
export function ServiceDown() {
  return (
    <p
      className="service-down"
      role="alert"
    >{t`Redakloop is briefly unavailable, usually for maintenance or an update. It comes back on its own within a few minutes and this page reconnects by itself. Your work is saved.`}</p>
  );
}

export function SignOutButton({ onSignOut }: { readonly onSignOut: () => void }) {
  return (
    <button type="button" className="button button-toolbar" onClick={onSignOut}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
        <path
          d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M14 8l4 4-4 4M18 12H9"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {t`Sign out`}
    </button>
  );
}

/** The shell's actions above a screen without the shared header, aligned to the right. */
export function PageActions({ children }: { readonly children?: ReactNode }) {
  const shell = useContext(ShellActionsContext);
  if (shell === null && children === undefined) return null;
  return (
    <div className="page-actions">
      {children}
      {shell}
    </div>
  );
}

/**
 * The theme and the screen language above a screen that comes before any record, such as sign-in
 * or sign-up (#2772), so a new person can change both before they have an account.
 */
export function PreferencesBar() {
  return (
    <div className="page-actions preferences-bar">
      <HeaderThemeToggle />
      <ScreenLanguageMenu />
    </div>
  );
}
