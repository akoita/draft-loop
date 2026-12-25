import { t } from "@lingui/core/macro";

import type { KeptVersionView } from "./kept-version-contract.js";

/** Says that the review ended on an earlier version, why, and where the later one is (#4007). */
export function KeptVersionNote({ kept }: { readonly kept: KeptVersionView | null | undefined }) {
  if (kept == null) return null;
  const { version, blockingFindings, passedOverVersion, passedOverBlockingFindings } = kept;
  return (
    <p className="setup-note" role="note">
      {t`The review kept version ${version}: it has fewer blocking findings (${blockingFindings}) than version ${passedOverVersion}, written after it (${passedOverBlockingFindings}). To read the later one, choose Compare with v${passedOverVersion}.`}
    </p>
  );
}

/**
 * Why the draft cannot show change marks, or null when it can. There is nothing to mark on a first
 * version. On a kept version the only other draft is a later one, so the marks would strike out
 * what came after and present the older words as new (#4075).
 */
export function changeMarksUnavailable(
  hasPreviousArtifact: boolean,
  kept: KeptVersionView | null | undefined,
): string | null {
  if (!hasPreviousArtifact) return t`There is no previous version to compare with.`;
  if (kept == null) return null;
  const { passedOverVersion } = kept;
  return t`Version ${passedOverVersion} was written after this one, so change marks would read backwards. Choose Compare with v${passedOverVersion} to read both.`;
}
