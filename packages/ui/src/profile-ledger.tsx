import { t } from "@lingui/core/macro";
/**
 * The Accomplishments section of the career profile (#3526): the accomplishment ledger of the
 * reviewed profile, grouped by role. Each accomplishment shows the candidate's part, its scale,
 * its outcome and why it mattered; a quoted value shows the evidence's words, an inferred one is
 * labelled. The candidate corrects a value in their own words, marks an entry wrong or sets where
 * it may be used (#3531); each save is a new ledger version. Listing them asks the worker for a build,
 * which counts as one model call, so it starts only when the person presses the button.
 *
 * The section, each role and each accomplishment fold, so a list of hundreds reads as its roles.
 */

import type { FactUsageLevel } from "@draft-loop/domain/fact-usage";
import { type ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import type { LedgerCapabilities } from "./accomplishment-ledger-capabilities.js";
import {
  type LedgerCorrectableField,
  type LedgerCorrectionInput,
  type LedgerEntryView,
  type LedgerFieldView,
  type LedgerPart,
  type LedgerScreenView,
  type LedgerUsageLevel,
  ledgerParts,
} from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import type { LedgerContradictionView } from "./ledger-contradictions-contract.js";
import { Chevron, usePageSectionLink } from "./page-sections.js";
import { factUsageLevelLabels } from "./profile-fact-usage.js";
import { LedgerContradictionCheck, LedgerEntryCheck } from "./profile-ledger-contradictions.js";
import {
  ledgerBuildMessage,
  ledgerBuildPending,
  ledgerPartLabels,
  ledgerPartWorthShowing,
  ledgerRoleGroups,
  ledgerStrengthLabels,
  plainLedgerText,
} from "./profile-ledger-model.js";
import { LedgerNearContext, ledgerEntriesNear } from "./profile-ledger-near.js";
import { LedgerPartQuestions } from "./profile-ledger-questions.js";
import { distinctLedgerEntries, LedgerRepeats } from "./profile-ledger-repeats.js";
import { ledgerSearchMinimumEntries, searchLedgerGroups } from "./profile-ledger-search.js";
import { useRememberedFold } from "./remembered-fold.js";

/**
 * How long to wait before the next read while a build waits: every 5 seconds for the first
 * minute, then every 15 seconds, for about 30 minutes in all (a large profile's build takes
 * several minutes). Undefined once the section stops reading by itself.
 */
export function ledgerPendingReadDelayMs(reads: number): number | undefined {
  if (reads < 12) return 5_000;
  if (reads < 12 + 116) return 15_000;
  return undefined;
}

export interface ProfileLedgerProps {
  readonly capabilities: LedgerCapabilities;
  readonly workspaceId: string;
  readonly profileId: string;
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  /** True when the shown profile version is reviewed; only a reviewed profile can be listed. */
  readonly reviewed: boolean;
  /** Read again after a review saves a new version. */
  readonly profileVersion: number;
}

/** The section's id: the menu goes to it, and its fold is remembered under it. */
const ledgerSectionId = "profile-accomplishments";

interface LedgerRead {
  readonly scope: string;
  readonly view: LedgerScreenView | null;
}

interface LedgerCheck {
  readonly scope: string;
  /** Every group asked this visit, over all checks. */
  readonly contradictions: readonly LedgerContradictionView[];
  /** True when the last check found nothing new. */
  readonly exhausted: boolean;
}

interface LedgerEntryChecks {
  readonly scope: string;
  /** The groups each checked entry's last check found. */
  readonly byEntry: Readonly<Record<string, readonly LedgerContradictionView[]>>;
}

export function ProfileLedger({
  capabilities,
  workspaceId,
  profileId,
  facts,
  reviewed,
  profileVersion,
}: ProfileLedgerProps) {
  const scope = `${workspaceId}/${profileId}@${profileVersion}`;
  const [read, setRead] = useState<LedgerRead | null>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    // `reads` is the poll tick: each new value reads again.
    if (reads < 0) return;
    let current = true;
    const readScope = `${workspaceId}/${profileId}@${profileVersion}`;
    capabilities.getLedger(workspaceId, profileId).then(
      (result) => {
        if (current) setRead({ scope: readScope, view: result.view });
      },
      () => {
        if (current) setProblem(t`Your accomplishments could not be loaded.`);
      },
    );
    return () => {
      current = false;
    };
  }, [capabilities, workspaceId, profileId, profileVersion, reads]);

  const shown = read !== null && read.scope === scope ? read : null;
  const view = shown?.view;
  const pending = ledgerBuildPending(view);

  useEffect(() => {
    const delay = ledgerPendingReadDelayMs(reads);
    if (!pending || delay === undefined) return;
    const timer = setTimeout(() => setReads((count) => count + 1), delay);
    return () => clearTimeout(timer);
  }, [pending, reads]);

  const build = useCallback(() => {
    setBusy(true);
    setProblem(undefined);
    const buildScope = scope;
    capabilities
      .buildLedger(workspaceId, profileId)
      .then(
        (result) => {
          setRead({ scope: buildScope, view: result.view });
          setReads(0);
        },
        () => setProblem(t`Listing your accomplishments did not start. Try again.`),
      )
      .finally(() => setBusy(false));
  }, [capabilities, workspaceId, profileId, scope]);

  const extend = useCallback(() => {
    setBusy(true);
    setProblem(undefined);
    const buildScope = scope;
    capabilities
      .extendLedger(workspaceId, profileId)
      .then(
        (result) => {
          setRead({ scope: buildScope, view: result.view });
          setReads(0);
        },
        () => setProblem(t`Looking for more accomplishments did not start. Try again.`),
      )
      .finally(() => setBusy(false));
  }, [capabilities, workspaceId, profileId, scope]);

  const correctLedger = capabilities.correctLedger;
  const baseVersion = shown?.view?.ledger?.version;
  const correct = useCallback(
    (corrections: readonly LedgerCorrectionInput[]) => {
      if (baseVersion === undefined || corrections.length === 0) {
        return;
      }
      setBusy(true);
      setProblem(undefined);
      const correctScope = scope;
      correctLedger(workspaceId, profileId, baseVersion, corrections)
        .then(
          (result) => setRead({ scope: correctScope, view: result.view }),
          () => {
            setProblem(t`Your correction was not saved. Reload the page and try again.`);
            setReads((count) => count + 1);
          },
        )
        .finally(() => setBusy(false));
    },
    [correctLedger, workspaceId, profileId, baseVersion, scope],
  );

  const checkContradictions = capabilities.checkContradictions;
  const [check, setCheck] = useState<LedgerCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const checkList = useCallback(() => {
    setChecking(true);
    setProblem(undefined);
    const checkScope = scope;
    const before = check?.scope === scope ? check.contradictions : [];
    checkContradictions(
      workspaceId,
      profileId,
      before.map(({ entryIds }) => entryIds),
    )
      .then(
        (result) =>
          setCheck({
            scope: checkScope,
            contradictions: [...before, ...result.contradictions],
            exhausted: result.contradictions.length === 0,
          }),
        () => setProblem(t`The check did not run. Nothing changed; try again later.`),
      )
      .finally(() => setChecking(false));
  }, [checkContradictions, workspaceId, profileId, scope, check]);

  const [entryChecks, setEntryChecks] = useState<LedgerEntryChecks | null>(null);
  const [checkingEntry, setCheckingEntry] = useState<string | undefined>();
  const checkEntry = useCallback(
    (entryId: string) => {
      setCheckingEntry(entryId);
      setProblem(undefined);
      const checkScope = scope;
      checkContradictions(workspaceId, profileId, [], entryId)
        .then(
          (result) =>
            setEntryChecks((current) => ({
              scope: checkScope,
              byEntry: {
                ...(current?.scope === checkScope ? current.byEntry : {}),
                [entryId]: result.contradictions,
              },
            })),
          () => setProblem(t`The check did not run. Nothing changed; try again later.`),
        )
        .finally(() => setCheckingEntry(undefined));
    },
    [checkContradictions, workspaceId, profileId, scope],
  );

  return (
    <ProfileLedgerView
      view={shown === null ? undefined : shown.view}
      facts={facts}
      reviewed={reviewed}
      busy={busy}
      problem={problem}
      onBuild={build}
      onExtend={extend}
      onCorrect={correct}
      onCheck={checkList}
      checking={checking}
      contradictions={check?.scope === scope ? check.contradictions : undefined}
      exhausted={check?.scope === scope && check.exhausted}
      onCheckEntry={checkEntry}
      checkingEntry={checkingEntry}
      entryChecks={entryChecks?.scope === scope ? entryChecks.byEntry : undefined}
    />
  );
}

export interface ProfileLedgerViewProps {
  /** Undefined until read; null when the profile has neither a ledger nor a build. */
  readonly view: LedgerScreenView | null | undefined;
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly reviewed: boolean;
  readonly busy: boolean;
  readonly problem: string | undefined;
  readonly onBuild: () => void;
  /** Looks for accomplishments the list misses; absent where the host cannot. */
  readonly onExtend?: (() => void) | undefined;
  /** Saves corrections; absent where the host cannot, and the entries are then read only. */
  readonly onCorrect?: ((corrections: readonly LedgerCorrectionInput[]) => void) | undefined;
  /** Checks the list for contradictions with one model call; absent where the host cannot. */
  readonly onCheck?: (() => void) | undefined;
  readonly checking?: boolean | undefined;
  /** The last check's groups; undefined before any check this visit. */
  readonly contradictions?: readonly LedgerContradictionView[] | undefined;
  /** True when the last check found nothing new. */
  readonly exhausted?: boolean | undefined;
  /** Checks one entry against the list with one model call; absent where the host cannot. */
  readonly onCheckEntry?: ((entryId: string) => void) | undefined;
  /** The entry whose check runs now. */
  readonly checkingEntry?: string | undefined;
  /** The groups each checked entry's last check found this visit. */
  readonly entryChecks?: Readonly<Record<string, readonly LedgerContradictionView[]>> | undefined;
}

/** What the section shows for one read, without reading: tested by rendering it. */
export function ProfileLedgerView({
  view,
  facts,
  reviewed,
  busy,
  problem,
  onBuild,
  onExtend,
  onCorrect,
  onCheck,
  checking,
  contradictions,
  exhausted,
  onCheckEntry,
  checkingEntry,
  entryChecks,
}: ProfileLedgerViewProps) {
  const id = useId();
  const read = view !== undefined;
  const pending = ledgerBuildPending(view);
  const ledger = view?.ledger;
  const message = view === null || view === undefined ? undefined : ledgerBuildMessage(view);
  // A build is offered for a reviewed profile with no list, a stale list or a failed build.
  const offerBuild =
    read && reviewed && (ledger === undefined || view?.stale === true || pending || failed(view));
  // More can be looked for on a current list that no build is working on.
  const offerExtend =
    onExtend !== undefined && read && reviewed && ledger !== undefined && !offerBuild;
  const near = useContext(LedgerNearContext) !== null;
  const [open, setOpen] = useRememberedFold(ledgerSectionId);
  const title = t`Accomplishments`;
  const count = ledger === undefined ? 0 : distinctLedgerEntries(ledger.entries).length;
  usePageSectionLink({ id: ledgerSectionId, title, count });
  const buildLabel = ledger === undefined ? t`List my accomplishments` : t`Update the list`;

  return (
    <section className="profile-ledger" aria-labelledby={`${id}-heading`}>
      <details
        id={ledgerSectionId}
        className="fact-group"
        // A review line that asked for its accomplishments opens the section they are in.
        open={open || near}
        onToggle={(event) => {
          const next = event.currentTarget.open;
          if (next !== (open || near)) setOpen(next);
        }}
      >
        <summary>
          <h3 id={`${id}-heading`}>{title}</h3>
          {count === 0 ? null : <span className="plain-profile-count">{count}</span>}
        </summary>
        <div className="profile-ledger-body">
          <p className="muted">{t`What your evidence supports, role by role. A quoted value shows your evidence's own words; an inferred one is labelled.`}</p>
          {problem === undefined ? null : (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}
          <p className="profile-ledger-status" role="status" aria-live="polite">
            {pending && message !== undefined ? (
              <span className="profile-generation-spinner" aria-hidden="true" />
            ) : null}
            {message ?? ""}
          </p>
          {read && !reviewed && ledger === undefined ? (
            <p className="muted">{t`Review this profile to list its accomplishments.`}</p>
          ) : null}
          {ledger !== undefined && view?.stale === true ? (
            <p className="muted">{t`Your profile was reviewed again after this list was made.`}</p>
          ) : null}
          {offerBuild ? (
            <div className="profile-ledger-actions">
              <button
                className="button button-outline"
                type="button"
                disabled={pending || busy}
                onClick={onBuild}
              >
                {buildLabel}
              </button>
              <span className="field-hint">{t`Makes one model call for each role or project.`}</span>
            </div>
          ) : null}
          {offerExtend ? (
            <div className="profile-ledger-actions">
              <button
                className="button button-outline"
                type="button"
                disabled={busy}
                onClick={onExtend}
              >
                {t`Look for more accomplishments`}
              </button>
              <span className="field-hint">{t`Asks first about the projects and roles with nothing listed yet, then about your longest lists while there is room. What is listed stays.`}</span>
            </div>
          ) : null}
          {ledger === undefined || onCorrect === undefined ? null : (
            <LedgerPartQuestions
              entries={distinctLedgerEntries(ledger.entries)}
              facts={facts}
              busy={busy}
              onCorrect={onCorrect}
            />
          )}
          {ledger === undefined ||
          onCorrect === undefined ||
          onCheck === undefined ||
          ledger.entries.length < 2 ? null : (
            <LedgerContradictionCheck
              entries={ledger.entries}
              facts={facts}
              busy={busy}
              checking={checking === true}
              contradictions={contradictions}
              exhausted={exhausted === true}
              onCheck={onCheck}
              onCorrect={onCorrect}
            />
          )}
          {ledger === undefined ? null : (
            <LedgerRoles
              entries={ledger.entries}
              facts={facts}
              busy={busy}
              onCorrect={onCorrect}
              onCheckEntry={onCheckEntry}
              checkingEntry={checkingEntry}
              entryChecks={entryChecks}
            />
          )}
          {ledger === undefined || ledger.patterns.length === 0 ? null : (
            <div className="profile-ledger-patterns">
              <h4>{t`Across roles`}</h4>
              <ul>
                {ledger.patterns.map((pattern) => (
                  <li key={pattern.id}>
                    {pattern.text} <span className="profile-ledger-tag">{t`Inferred`}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}

function failed(view: LedgerScreenView | null | undefined): boolean {
  const build = view?.build;
  if (build === undefined || build.status === "pending") return false;
  return build.status === "failed" || (build.outcome !== "built" && build.outcome !== "kept");
}

function LedgerRoles({
  entries,
  facts,
  busy,
  onCorrect,
  onCheckEntry,
  checkingEntry,
  entryChecks,
}: {
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly busy: boolean;
  readonly onCorrect: ProfileLedgerViewProps["onCorrect"];
  readonly onCheckEntry: ProfileLedgerViewProps["onCheckEntry"];
  readonly checkingEntry: ProfileLedgerViewProps["checkingEntry"];
  readonly entryChecks: ProfileLedgerViewProps["entryChecks"];
}) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [withRepeats, setWithRepeats] = useState(false);
  /** Roles the person folded or opened by hand; a search keeps its own. */
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const near = useContext(LedgerNearContext);
  const nearRef = useRef<HTMLDivElement>(null);
  const nearText = near?.text;
  useEffect(() => {
    if (nearText !== undefined) nearRef.current?.scrollIntoView?.({ block: "start" });
  }, [nearText]);
  if (entries.length === 0) {
    return <p className="muted">{t`Your evidence names no accomplishments yet.`}</p>;
  }
  const distinct = distinctLedgerEntries(entries);
  const listed = withRepeats ? entries : distinct;
  const nearIds = near === null ? null : new Set(ledgerEntriesNear(entries, near.text));
  const searchable = nearIds === null && listed.length >= ledgerSearchMinimumEntries;
  const groups = searchLedgerGroups(
    ledgerRoleGroups(
      nearIds === null ? listed : entries.filter(({ id }) => nearIds.has(id)),
      facts,
    ),
    searchable ? query : "",
  );
  const shown = groups.reduce((total, group) => total + group.entries.length, 0);
  const total = listed.length;
  // A short list and the few entries behind a review line are read whole; a search opens the
  // roles that hold what it found.
  const searching = searchable && query.trim() !== "";
  return (
    <div className="profile-ledger-roles">
      {near === null || nearIds === null ? null : (
        <div className="profile-ledger-near" ref={nearRef}>
          <p>
            <strong>
              {nearIds.size === 0
                ? t`No accomplishment in your list matches this line.`
                : t`The accomplishments closest to this line`}
            </strong>
          </p>
          <blockquote>{near.text}</blockquote>
          <p className="field-hint">
            {nearIds.size === 0
              ? t`Search the whole list for a word of it instead.`
              : t`Correct the one that is not accurate, or mark it as wrong. A new review then writes from the corrected list.`}
          </p>
          <button className="button button-quiet" type="button" onClick={near.clear}>
            {t`Show all ${total} accomplishments`}
          </button>
        </div>
      )}
      {searchable ? (
        <div className="profile-ledger-search">
          <label htmlFor={searchId}>{t`Search your accomplishments`}</label>
          <input
            id={searchId}
            type="search"
            value={query}
            placeholder={t`A word, a project, an employer`}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="field-hint" role="status" aria-live="polite">
            {query.trim() === "" ? "" : t`${shown} of ${total} shown`}
          </span>
        </div>
      ) : null}
      {nearIds === null ? (
        <LedgerRepeats
          count={entries.length - distinct.length}
          shown={withRepeats}
          onToggle={() => setWithRepeats((current) => !current)}
        />
      ) : null}
      {groups.length === 0 && nearIds === null ? (
        <p className="muted">{t`No accomplishment matches. Try fewer or other words.`}</p>
      ) : null}
      {groups.map((group) => (
        <LedgerRole
          key={group.subjectId}
          title={group.title}
          count={group.entries.length}
          open={overrides.get(`${searching}:${group.subjectId}`) ?? (searching || !searchable)}
          onOpenChange={(next) =>
            setOverrides((current) => new Map(current).set(`${searching}:${group.subjectId}`, next))
          }
        >
          <ul className="profile-ledger-entries">
            {group.entries.map((entry) => (
              <LedgerEntryItem
                key={entry.id}
                entry={entry}
                entries={entries}
                facts={facts}
                busy={busy}
                onCorrect={onCorrect}
                onCheckEntry={onCheckEntry}
                checkingEntry={checkingEntry}
                entryChecks={entryChecks}
                startsOpen={!searchable}
              />
            ))}
          </ul>
        </LedgerRole>
      ))}
    </div>
  );
}

/** One role or project of the list: its name and how many accomplishments it holds fold them. */
function LedgerRole({
  title,
  count,
  open,
  onOpenChange,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: ReactNode;
}) {
  return (
    <details
      className="fact-group profile-ledger-role"
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next !== open) onOpenChange(next);
      }}
    >
      <summary>
        <h4>{title}</h4>
        <span className="plain-profile-count">{count}</span>
      </summary>
      {children}
    </details>
  );
}

/** One accomplishment as the list shows it, with its correction form (#3869 reuses it in the review). */
export function LedgerEntryItem({
  entry,
  entries,
  facts,
  busy,
  onCorrect,
  onCheckEntry,
  checkingEntry,
  entryChecks,
  footer,
  startsOpen,
}: {
  readonly entry: LedgerEntryView;
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly busy: boolean;
  readonly onCorrect: ProfileLedgerViewProps["onCorrect"];
  readonly onCheckEntry?: ProfileLedgerViewProps["onCheckEntry"];
  readonly checkingEntry?: ProfileLedgerViewProps["checkingEntry"];
  readonly entryChecks?: ProfileLedgerViewProps["entryChecks"];
  /** What a host adds under the entry, such as the review's own action on it. */
  readonly footer?: ReactNode;
  /** Folds the entry to its first line, open or not at first; without it the entry is always whole. */
  readonly startsOpen?: boolean;
}) {
  const parts = ledgerPartLabels();
  const strengths = ledgerStrengthLabels();
  const usages = factUsageLevelLabels();
  const tags = (
    <>
      <span className="profile-ledger-tag">{strengths[entry.strength]}</span>
      {entry.review?.wrong === true ? (
        <span className="profile-ledger-tag">{t`Marked wrong: never used`}</span>
      ) : null}
      {entry.review?.usage === undefined ? null : (
        <span className="profile-ledger-tag">{usages[entry.review.usage]}</span>
      )}
    </>
  );
  const body = (
    <>
      <dl>
        {ledgerPartWorthShowing(entry.part) ? (
          <>
            <dt>{t`Your part`}</dt>
            <dd>
              <LedgerValue field={{ ...entry.part, value: parts[entry.part.value] }} />
            </dd>
          </>
        ) : null}
        {entry.scale === undefined ? null : (
          <>
            <dt>{t`Scale`}</dt>
            <dd>
              <LedgerValue field={entry.scale} />
            </dd>
          </>
        )}
        {entry.outcome === undefined ? null : (
          <>
            <dt>{t`Outcome`}</dt>
            <dd>
              <LedgerValue field={entry.outcome} />
            </dd>
          </>
        )}
        {entry.consequence === undefined ? null : (
          <>
            <dt>{t`Why it mattered`}</dt>
            <dd>
              <LedgerValue field={entry.consequence} />
            </dd>
          </>
        )}
        {entry.skills.length === 0 ? null : (
          <>
            <dt>{t`Skills shown`}</dt>
            <dd>
              {entry.skills.map((skill) => (
                <span key={`${entry.id}:${skill.value}`} className="profile-ledger-skill">
                  <LedgerValue field={skill} />
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>
      {onCorrect === undefined ? null : (
        <LedgerEntryEditor
          // A saved correction changes the entry, which starts the form afresh.
          key={JSON.stringify(entry)}
          entry={entry}
          busy={busy}
          onCorrect={onCorrect}
        />
      )}
      {onCorrect === undefined ||
      onCheckEntry === undefined ||
      entries.length < 2 ||
      entry.review?.wrong === true ? null : (
        <LedgerEntryCheck
          entry={entry}
          entries={entries}
          facts={facts}
          busy={busy || checkingEntry !== undefined}
          checking={checkingEntry === entry.id}
          contradictions={entryChecks?.[entry.id]}
          onCheck={() => onCheckEntry(entry.id)}
          onCorrect={onCorrect}
        />
      )}
      {footer}
    </>
  );
  return (
    <li
      className={
        entry.review?.wrong === true
          ? "profile-ledger-entry profile-ledger-entry-wrong"
          : "profile-ledger-entry"
      }
    >
      {startsOpen === undefined ? (
        <>
          <p className="profile-ledger-action">
            <LedgerValue field={entry.action} /> {tags}
          </p>
          {body}
        </>
      ) : (
        <details open={startsOpen}>
          <summary className="profile-ledger-action">
            <Chevron />
            <span className="profile-ledger-line">{plainLedgerText(entry.action.value)}</span>
            <span className="profile-ledger-tags">
              <LedgerValueMark field={entry.action} />
              {tags}
            </span>
          </summary>
          {entry.action.quote === undefined || entry.action.stated === true ? null : (
            <q className="profile-ledger-quote">{plainLedgerText(entry.action.quote)}</q>
          )}
          {body}
        </details>
      )}
    </li>
  );
}

/** Says a value is the candidate's own words or an inference; a quoted one shows its quote. */
function LedgerValueMark({ field }: { readonly field: LedgerFieldView }) {
  if (field.stated === true) return <span className="profile-ledger-tag">{t`Your words`}</span>;
  if (field.quote !== undefined) return null;
  return <span className="profile-ledger-tag">{t`Inferred`}</span>;
}

function LedgerValue({ field }: { readonly field: LedgerFieldView }) {
  return (
    <span className="profile-ledger-value">
      {plainLedgerText(field.value)}
      {field.stated === true || field.quote === undefined ? (
        <>
          {" "}
          <LedgerValueMark field={field} />
        </>
      ) : (
        <q className="profile-ledger-quote">{plainLedgerText(field.quote)}</q>
      )}
    </span>
  );
}

const editableFields: readonly LedgerCorrectableField[] = [
  "action",
  "scale",
  "outcome",
  "consequence",
];

function editableFieldLabel(field: LedgerCorrectableField): string {
  switch (field) {
    case "action":
      return t`What you did`;
    case "scale":
      return t`Scale`;
    case "outcome":
      return t`Outcome`;
    case "consequence":
      return t`Why it mattered`;
  }
}

/** The corrections a form's values make to an entry: only what changed. */
export function ledgerEntryCorrections(
  entry: LedgerEntryView,
  values: Readonly<Record<LedgerCorrectableField, string>>,
  part: LedgerPart,
  usage: LedgerUsageLevel | "",
): LedgerCorrectionInput[] {
  const corrections: LedgerCorrectionInput[] = [];
  for (const field of editableFields) {
    const value = values[field].trim();
    if (value !== "" && value !== (entry[field]?.value ?? "")) {
      corrections.push({ kind: "correct", entryId: entry.id, field, value });
    }
  }
  if (part !== entry.part.value) corrections.push({ kind: "part", entryId: entry.id, part });
  if (usage !== (entry.review?.usage ?? "")) {
    corrections.push({ kind: "usage", entryId: entry.id, usage: usage === "" ? null : usage });
  }
  return corrections;
}

function LedgerEntryEditor({
  entry,
  busy,
  onCorrect,
}: {
  readonly entry: LedgerEntryView;
  readonly busy: boolean;
  readonly onCorrect: (corrections: readonly LedgerCorrectionInput[]) => void;
}) {
  const id = useId();
  const [values, setValues] = useState(
    () =>
      Object.fromEntries(
        editableFields.map((field) => [field, entry[field]?.value ?? ""]),
      ) as Record<LedgerCorrectableField, string>,
  );
  const [part, setPart] = useState<LedgerPart>(entry.part.value);
  const [usage, setUsage] = useState<LedgerUsageLevel | "">(entry.review?.usage ?? "");
  const parts = ledgerPartLabels();
  const usages = factUsageLevelLabels();
  const corrections = ledgerEntryCorrections(entry, values, part, usage);
  const wrong = entry.review?.wrong === true;
  return (
    <div className="profile-ledger-edit">
      <button
        className="button button-outline"
        type="button"
        disabled={busy}
        onClick={() => onCorrect([{ kind: "wrong", entryId: entry.id, wrong: !wrong }])}
      >
        {wrong ? t`Not wrong after all` : t`Mark as wrong`}
      </button>
      <details>
        <summary>{t`Correct this accomplishment`}</summary>
        <form
          className="profile-ledger-edit-form"
          onSubmit={(event) => {
            event.preventDefault();
            onCorrect(corrections);
          }}
        >
          {editableFields.map((field) => (
            <label key={field} htmlFor={`${id}-${field}`}>
              <span>{editableFieldLabel(field)}</span>
              <textarea
                id={`${id}-${field}`}
                rows={2}
                maxLength={1000}
                value={values[field]}
                disabled={busy}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [field]: event.target.value }))
                }
              />
            </label>
          ))}
          <label htmlFor={`${id}-part`}>
            <span>{t`Your part`}</span>
            <select
              id={`${id}-part`}
              value={part}
              disabled={busy}
              onChange={(event) => setPart(event.target.value as LedgerPart)}
            >
              {ledgerParts.map((option) => (
                <option key={option} value={option}>
                  {parts[option]}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={`${id}-usage`}>
            <span>{t`Where it may be used`}</span>
            <select
              id={`${id}-usage`}
              value={usage}
              disabled={busy}
              onChange={(event) => setUsage(event.target.value as LedgerUsageLevel | "")}
            >
              <option value="">{t`As its role allows`}</option>
              {(Object.keys(usages) as FactUsageLevel[]).map((level) => (
                <option key={level} value={level}>
                  {usages[level]}
                </option>
              ))}
            </select>
          </label>
          <p className="field-hint">{t`Your words replace the value and are marked as yours. Saving keeps the earlier version.`}</p>
          <button className="button" type="submit" disabled={busy || corrections.length === 0}>
            {t`Save corrections`}
          </button>
        </form>
      </details>
    </div>
  );
}
