import { t } from "@lingui/core/macro";
/**
 * Wording and rules for archiving and restoring applications on Home. Pure, so every
 * state of the card actions is testable without a DOM.
 */
import type { ApplicationSummaryView } from "./application-contract.js";

export type ApplicationAction = "archive" | "restore";

export type ApplicationActionNotice =
  | { readonly kind: "success"; readonly message: string }
  | { readonly kind: "error"; readonly message: string };

const failureFallbacks = (): Readonly<Record<ApplicationAction, string>> => ({
  archive: t`The application could not be archived. Try again.`,
  restore: t`The application could not be restored. Try again.`,
});

export function partitionApplications(applications: readonly ApplicationSummaryView[]): {
  readonly active: readonly ApplicationSummaryView[];
  readonly archived: readonly ApplicationSummaryView[];
} {
  return {
    active: applications.filter((application) => application.archivedAt === null),
    archived: applications.filter((application) => application.archivedAt !== null),
  };
}

export function applicationActionSuccessNotice(
  name: string,
  action: ApplicationAction,
): ApplicationActionNotice {
  const message =
    action === "archive"
      ? t`Archived "${name}". Show archived applications to restore it.`
      : t`Restored "${name}".`;
  return { kind: "success", message };
}

/**
 * The host words refusals ("can only be archived", "was not found") without any path, so they are
 * shown as written; anything else falls back to a fixed sentence.
 */
export function applicationActionErrorNotice(
  error: unknown,
  action: ApplicationAction,
): ApplicationActionNotice {
  const message = error instanceof Error ? error.message.trim() : "";
  return {
    kind: "error",
    message: message === "" || message.length > 300 ? failureFallbacks()[action] : message,
  };
}
