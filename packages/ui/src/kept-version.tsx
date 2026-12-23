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
