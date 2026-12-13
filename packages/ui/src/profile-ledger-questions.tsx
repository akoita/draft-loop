import { t } from "@lingui/core/macro";
import { useId, useState } from "react";

import type {
  LedgerCorrectionInput,
  LedgerEntryView,
  LedgerPart,
} from "./accomplishment-ledger-contract.js";
import { ledgerParts } from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import { browserPreferenceStorage } from "./home-list-preferences.js";
import { type LedgerPartConflict, ledgerPartConflicts } from "./profile-ledger-conflicts.js";
import { ledgerPartLabels, ledgerRoleTitle, plainLedgerText } from "./profile-ledger-model.js";
import {
  type LedgerPartProposalReason,
  ledgerConflictKey,
  ledgerPartProposal,
  ledgerProposalBatch,
  ledgerSamePartAnswers,
  readLedgerDifferentWork,
  writeLedgerDifferentWork,
} from "./profile-ledger-settle.js";

/** Questions shown at once: a longer list reads as a chore, and each answer brings the next. */
export const ledgerQuestionsShown = 3;

const proposalReasons = (): Readonly<Record<LedgerPartProposalReason, string>> => ({
  stated: t`You said so on one of them.`,
  quoted: t`Your evidence says so in its own words.`,
  cautious: t`The more cautious reading: nothing in your evidence settles it.`,
});

/**
 * The points to settle above the accomplishment list: each is the same work listed with two
 * different readings of the candidate's part. Each question shows the entries side by side with
 * their role and a suggested answer; one click accepts it, for one question or for all. The
 * answers are saved as the person's own words, so the question does not come back. Entries the
 * person calls different work are set aside on this device and nothing is saved.
 */
export function LedgerPartQuestions({
  entries,
  facts = [],
  busy,
  onCorrect,
  different,
  onDifferent,
}: {
  readonly entries: readonly LedgerEntryView[];
  readonly facts?: readonly CanonicalCandidateProfileFactResult[] | undefined;
  readonly busy: boolean;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
  /** Questions set aside as different work; read from this device when absent. */
  readonly different?: ReadonlySet<string> | undefined;
  readonly onDifferent?: ((keys: ReadonlySet<string>) => void) | undefined;
}) {
  const id = useId();
  const [remembered, setRemembered] = useState<ReadonlySet<string>>(() =>
    readLedgerDifferentWork(browserPreferenceStorage()),
  );
  const setAside = different ?? remembered;
  const conflicts = ledgerPartConflicts(entries).filter(
    (conflict) => !setAside.has(ledgerConflictKey(conflict)),
  );
  if (conflicts.length === 0) return null;
  const count = conflicts.length;
  const later = count - Math.min(count, ledgerQuestionsShown);
  const batch = ledgerProposalBatch(conflicts);
  const settled = batch.settled;
  const markDifferent = (conflict: LedgerPartConflict) => {
    const next = new Set([...setAside, ledgerConflictKey(conflict)]);
    setRemembered(next);
    writeLedgerDifferentWork(browserPreferenceStorage(), next);
    onDifferent?.(next);
  };
  return (
    <section className="profile-ledger-questions" aria-labelledby={`${id}-heading`}>
      <h4 id={`${id}-heading`}>
        {count === 1 ? t`1 point to settle` : t`${count} points to settle`}
      </h4>
      <p className="muted">{t`The same work is listed more than once with a different part for you. Accept the suggestion or say which is true: a CV states your part from this.`}</p>
      {settled < 2 ? null : (
        <div className="profile-ledger-actions">
          <button
            className="button button-outline"
            type="button"
            disabled={busy}
            onClick={() => onCorrect(batch.corrections)}
          >
            {settled === count
              ? t`Accept all ${settled} suggestions`
              : t`Accept the next ${settled} suggestions`}
          </button>
          <span className="field-hint">{t`Applies the suggested part to each question, including those not shown yet. You can correct any accomplishment later.`}</span>
        </div>
      )}
      <ul className="profile-ledger-question-list">
        {conflicts.slice(0, ledgerQuestionsShown).map((conflict) => (
          <li key={ledgerConflictKey(conflict)}>
            <LedgerPartQuestion
              conflict={conflict}
              facts={facts}
              busy={busy}
              onCorrect={onCorrect}
              onDifferent={() => markDifferent(conflict)}
            />
          </li>
        ))}
      </ul>
      {later === 0 ? null : <p className="field-hint">{t`${later} more after these.`}</p>}
    </section>
  );
}

function LedgerPartQuestion({
  conflict,
  facts,
  busy,
  onCorrect,
  onDifferent,
}: {
  readonly conflict: LedgerPartConflict;
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly busy: boolean;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
  readonly onDifferent: () => void;
}) {
  const id = useId();
  const labels = ledgerPartLabels();
  const proposal = ledgerPartProposal(conflict);
  const [parts, setParts] = useState<Readonly<Record<string, LedgerPart>>>(() =>
    Object.fromEntries(conflict.entries.map((entry) => [entry.id, entry.part.value])),
  );
  const first = conflict.entries[0];
  const role = first === undefined ? "" : ledgerRoleTitle(first, facts);
  const others = ledgerParts.filter(
    (part) => part !== proposal.part && conflict.entries.some((entry) => entry.part.value === part),
  );
  return (
    <div className="profile-ledger-question">
      {role === "" ? null : <p className="profile-ledger-question-role">{role}</p>}
      <div className="profile-ledger-question-pair">
        {conflict.entries.map((entry) => (
          <div key={entry.id} className="profile-ledger-question-entry">
            <p>{plainLedgerText(entry.action.value)}</p>
            <span className="profile-ledger-tag">{labels[entry.part.value]}</span>
          </div>
        ))}
      </div>
      <p className="profile-ledger-question-text">
        {t`Suggested for all of them: ${labels[proposal.part]}.`}{" "}
        <span className="muted">{proposalReasons()[proposal.reason]}</span>
      </p>
      <div className="profile-ledger-actions">
        <button
          className="button button-primary"
          type="button"
          disabled={busy}
          onClick={() => onCorrect(ledgerSamePartAnswers(conflict, proposal.part))}
        >
          {t`Accept: ${labels[proposal.part]}`}
        </button>
        {others.map((part) => (
          <button
            key={part}
            className="button button-outline"
            type="button"
            disabled={busy}
            onClick={() => onCorrect(ledgerSamePartAnswers(conflict, part))}
          >
            {labels[part]}
          </button>
        ))}
        <button className="button button-quiet" type="button" disabled={busy} onClick={onDifferent}>
          {t`These are different things`}
        </button>
      </div>
      <details className="profile-ledger-question-each">
        <summary>{t`Set a different part for each`}</summary>
        <form
          className="profile-ledger-question"
          onSubmit={(event) => {
            event.preventDefault();
            onCorrect(ledgerPartAnswers(conflict, parts));
          }}
        >
          {conflict.entries.map((entry) => (
            <div key={entry.id} className="profile-ledger-question-entry">
              <label htmlFor={`${id}-${entry.id}`}>{plainLedgerText(entry.action.value)}</label>
              <select
                id={`${id}-${entry.id}`}
                value={parts[entry.id] ?? entry.part.value}
                disabled={busy}
                onChange={(event) =>
                  setParts((current) => ({
                    ...current,
                    [entry.id]: event.target.value as LedgerPart,
                  }))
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
      </details>
    </div>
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
