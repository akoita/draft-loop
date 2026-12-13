import { t } from "@lingui/core/macro";
import { useId, useState } from "react";

import type {
  LedgerCorrectionInput,
  LedgerEntryView,
  LedgerPart,
} from "./accomplishment-ledger-contract.js";
import { ledgerParts } from "./accomplishment-ledger-contract.js";
import { type LedgerPartConflict, ledgerPartConflicts } from "./profile-ledger-conflicts.js";
import { ledgerPartLabels, plainLedgerText } from "./profile-ledger-model.js";

/** Questions shown at once: a longer list reads as a chore, and each answer brings the next. */
export const ledgerQuestionsShown = 3;

/**
 * The points to settle above the accomplishment list: each is the same work listed with two
 * different readings of the candidate's part. The person says their part for each entry and
 * confirms; the answers are saved as their own words, so the question does not come back.
 */
export function LedgerPartQuestions({
  entries,
  busy,
  onCorrect,
}: {
  readonly entries: readonly LedgerEntryView[];
  readonly busy: boolean;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
}) {
  const id = useId();
  const conflicts = ledgerPartConflicts(entries);
  if (conflicts.length === 0) return null;
  const count = conflicts.length;
  const later = count - Math.min(count, ledgerQuestionsShown);
  return (
    <section className="profile-ledger-questions" aria-labelledby={`${id}-heading`}>
      <h4 id={`${id}-heading`}>
        {count === 1 ? t`1 point to settle` : t`${count} points to settle`}
      </h4>
      <p className="muted">{t`The same work is listed more than once with a different part for you. Say which is true: a CV states your part from this.`}</p>
      <ul className="profile-ledger-question-list">
        {conflicts.slice(0, ledgerQuestionsShown).map((conflict) => (
          <li key={conflict.entries.map((entry) => entry.id).join(" ")}>
            <LedgerPartQuestion conflict={conflict} busy={busy} onCorrect={onCorrect} />
          </li>
        ))}
      </ul>
      {later === 0 ? null : <p className="field-hint">{t`${later} more after these.`}</p>}
    </section>
  );
}

function LedgerPartQuestion({
  conflict,
  busy,
  onCorrect,
}: {
  readonly conflict: LedgerPartConflict;
  readonly busy: boolean;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
}) {
  const id = useId();
  const labels = ledgerPartLabels();
  const [parts, setParts] = useState<Readonly<Record<string, LedgerPart>>>(() =>
    Object.fromEntries(conflict.entries.map((entry) => [entry.id, entry.part.value])),
  );
  return (
    <form
      className="profile-ledger-question"
      onSubmit={(event) => {
        event.preventDefault();
        onCorrect(ledgerPartAnswers(conflict, parts));
      }}
    >
      {conflict.entries.map((entry) => (
        <div key={entry.id} className="profile-ledger-question-entry">
          <p>{plainLedgerText(entry.action.value)}</p>
          <label htmlFor={`${id}-${entry.id}`}>{t`Your part`}</label>
          <select
            id={`${id}-${entry.id}`}
            value={parts[entry.id] ?? entry.part.value}
            disabled={busy}
            onChange={(event) =>
              setParts((current) => ({ ...current, [entry.id]: event.target.value as LedgerPart }))
            }
          >
            {ledgerParts.map((part) => (
              <option key={part} value={part}>
                {labels[part]}
              </option>
            ))}
          </select>
        </div>
      ))}
      <button className="button button-outline" type="submit" disabled={busy}>
        {t`Confirm my part`}
      </button>
    </form>
  );
}

/** One part correction per entry of the question, so every part becomes the person's own words. */
export function ledgerPartAnswers(
  conflict: LedgerPartConflict,
  parts: Readonly<Record<string, LedgerPart>>,
): LedgerCorrectionInput[] {
  return conflict.entries.map((entry) => ({
    kind: "part",
    entryId: entry.id,
    part: parts[entry.id] ?? entry.part.value,
  }));
}
