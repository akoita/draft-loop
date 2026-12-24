import { plural, t } from "@lingui/core/macro";
import type { LedgerEntryView } from "./accomplishment-ledger-contract.js";

/*
 * The list shows each accomplishment once (#4058): an entry that says what a fuller entry of the
 * same role or project already says is folded, as a run leaves it out, and one button shows it.
 */

/** The entries that do not say again what another one says, in their order. */
export function distinctLedgerEntries(
  entries: readonly LedgerEntryView[],
): readonly LedgerEntryView[] {
  return entries.filter(({ repeated }) => repeated !== true);
}

export interface LedgerRepeatsProps {
  /** How many entries say again what another one says. */
  readonly count: number;
  readonly shown: boolean;
  readonly onToggle: () => void;
}

export function LedgerRepeats({ count, shown, onToggle }: LedgerRepeatsProps) {
  if (count === 0) return null;
  return (
    <div className="profile-ledger-actions">
      <button className="button button-quiet" type="button" aria-pressed={shown} onClick={onToggle}>
        {t`Show repeated wordings`}
      </button>
      <span className="field-hint">
        {plural(count, {
          one: "# entry says the same as another one here in other words. A review reads that accomplishment once.",
          other:
            "# entries say the same as others here in other words. A review reads each accomplishment once.",
        })}
      </span>
    </div>
  );
}
