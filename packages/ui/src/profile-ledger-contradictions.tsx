import { t } from "@lingui/core/macro";
import { useId, useState } from "react";

import type {
  LedgerCorrectionInput,
  LedgerEntryView,
  LedgerPart,
} from "./accomplishment-ledger-contract.js";
import { ledgerParts } from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import type { LedgerContradictionView } from "./ledger-contradictions-contract.js";
import { ledgerPartLabels, ledgerRoleTitle, plainLedgerText } from "./profile-ledger-model.js";

/**
 * Check my list for contradictions (#3843): a button that makes one model call over the list, and
 * the questions it returns. Each question shows the entries that tell the same work two ways. The
 * person sets their part, marks an entry wrong, or says the entries do not conflict. The questions
 * live for the visit; the answers are saved through the list's corrections.
 */

/** A check's groups whose entries are still open: in the list and not marked wrong. */
export function openLedgerContradictions(
  contradictions: readonly LedgerContradictionView[],
  entries: readonly LedgerEntryView[],
): { readonly question: string; readonly entries: readonly LedgerEntryView[] }[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return contradictions.flatMap(({ question, entryIds }) => {
    const open = entryIds
      .map((id) => byId.get(id))
      .filter((entry): entry is LedgerEntryView => entry !== undefined)
      .filter((entry) => entry.review?.wrong !== true);
    return open.length < 2 ? [] : [{ question, entries: open }];
  });
}

export interface LedgerContradictionCheckProps {
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly busy: boolean;
  /** True while the check's model call runs. */
  readonly checking: boolean;
  /** The last check's groups; undefined before any check this visit. */
  readonly contradictions: readonly LedgerContradictionView[] | undefined;
  /** True when the last check found nothing new. */
  readonly exhausted?: boolean | undefined;
  readonly onCheck: () => void;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
}

export function LedgerContradictionCheck({
  entries,
  facts,
  busy,
  checking,
  contradictions,
  exhausted,
  onCheck,
  onCorrect,
}: LedgerContradictionCheckProps) {
  const id = useId();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const keyOf = (group: { readonly entries: readonly LedgerEntryView[] }) =>
    group.entries.map((entry) => entry.id).join(" ");
  const open =
    contradictions === undefined
      ? []
      : openLedgerContradictions(contradictions, entries).filter(
          (group) => !dismissed.has(keyOf(group)),
        );
  const count = open.length;
  return (
    <section className="profile-ledger-questions" aria-labelledby={`${id}-heading`}>
      <h4 id={`${id}-heading`}>{t`The same work told two ways`}</h4>
      <div className="profile-ledger-actions">
        <button
          className="button button-outline"
          type="button"
          disabled={busy || checking}
          onClick={onCheck}
        >
          {contradictions === undefined
            ? t`Check my list for contradictions`
            : t`Look for more questions`}
        </button>
        <span className="field-hint">{t`Makes one model call over your whole list.`}</span>
      </div>
      <p className="profile-ledger-status" role="status" aria-live="polite">
        {checking ? (
          <>
            <span className="profile-generation-spinner" aria-hidden="true" />
            {t`Reading your list. This can take a minute.`}
          </>
        ) : contradictions === undefined ? (
          ""
        ) : exhausted === true ? (
          t`No new question was found.`
        ) : count === 0 ? (
          t`Nothing left to settle from this check.`
        ) : count === 1 ? (
          t`1 question to answer.`
        ) : (
          t`${count} questions to answer.`
        )}
      </p>
      {count === 0 ? null : (
        <ul className="profile-ledger-question-list">
          {open.map((group) => (
            <li key={keyOf(group)}>
              <LedgerContradictionQuestion
                question={group.question}
                entries={group.entries}
                facts={facts}
                busy={busy}
                onCorrect={onCorrect}
                onDismiss={() => setDismissed((current) => new Set([...current, keyOf(group)]))}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export interface LedgerEntryCheckProps {
  readonly entry: LedgerEntryView;
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly busy: boolean;
  /** True while this entry's check runs. */
  readonly checking: boolean;
  /** The groups its last check found; undefined before any check of it this visit. */
  readonly contradictions: readonly LedgerContradictionView[] | undefined;
  readonly onCheck: () => void;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
}

/**
 * Check one accomplishment against the list (#3854): one model call that looks only for entries
 * telling the same work as this one, and the questions it returns, shown under the entry.
 */
export function LedgerEntryCheck({
  entry,
  entries,
  facts,
  busy,
  checking,
  contradictions,
  onCheck,
  onCorrect,
}: LedgerEntryCheckProps) {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const keyOf = (group: { readonly entries: readonly LedgerEntryView[] }) =>
    group.entries.map((member) => member.id).join(" ");
  const open =
    contradictions === undefined
      ? []
      : openLedgerContradictions(contradictions, entries).filter(
          (group) =>
            !dismissed.has(keyOf(group)) && group.entries.some((member) => member.id === entry.id),
        );
  return (
    <div className="profile-ledger-entry-check">
      <div className="profile-ledger-actions">
        <button
          className="button button-outline"
          type="button"
          disabled={busy || checking}
          onClick={onCheck}
        >
          {t`Check this against my list`}
        </button>
        <span className="profile-ledger-status" role="status" aria-live="polite">
          {checking ? (
            <>
              <span className="profile-generation-spinner" aria-hidden="true" />
              {t`Looking for the same work told differently.`}
            </>
          ) : contradictions === undefined ? (
            ""
          ) : open.length === 0 ? (
            t`Nothing in your list disagrees with this one.`
          ) : (
            ""
          )}
        </span>
      </div>
      {open.length === 0 ? null : (
        <ul className="profile-ledger-question-list">
          {open.map((group) => (
            <li key={keyOf(group)}>
              <LedgerContradictionQuestion
                question={group.question}
                entries={group.entries}
                facts={facts}
                busy={busy}
                onCorrect={onCorrect}
                onDismiss={() => setDismissed((current) => new Set([...current, keyOf(group)]))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LedgerContradictionQuestion({
  question,
  entries,
  facts,
  busy,
  onCorrect,
  onDismiss,
}: {
  readonly question: string;
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly busy: boolean;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
  readonly onDismiss: () => void;
}) {
  const id = useId();
  const labels = ledgerPartLabels();
  const [parts, setParts] = useState<Readonly<Record<string, LedgerPart>>>(() =>
    Object.fromEntries(entries.map((entry) => [entry.id, entry.part.value])),
  );
  return (
    <form
      className="profile-ledger-question"
      onSubmit={(event) => {
        event.preventDefault();
        onCorrect(
          entries.map((entry) => ({
            kind: "part",
            entryId: entry.id,
            part: parts[entry.id] ?? entry.part.value,
          })),
        );
        onDismiss();
      }}
    >
      <p className="profile-ledger-question-text">{question}</p>
      {entries.map((entry) => (
        <div key={entry.id} className="profile-ledger-question-entry">
          <p>{plainLedgerText(entry.action.value)}</p>
          <span className="field-hint">{ledgerRoleTitle(entry, facts)}</span>
          <div className="profile-ledger-actions">
            <label htmlFor={`${id}-${entry.id}`}>{t`Your part`}</label>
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
            <button
              className="button button-outline"
              type="button"
              disabled={busy}
              onClick={() => onCorrect([{ kind: "wrong", entryId: entry.id, wrong: true }])}
            >
              {t`Mark as wrong`}
            </button>
          </div>
        </div>
      ))}
      <div className="profile-ledger-actions">
        <button className="button button-outline" type="submit" disabled={busy}>
          {t`Confirm my part`}
        </button>
        <button className="button button-quiet" type="button" disabled={busy} onClick={onDismiss}>
          {t`These do not conflict`}
        </button>
      </div>
    </form>
  );
}
