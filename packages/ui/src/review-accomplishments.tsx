import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import type { LedgerCapabilities } from "./accomplishment-ledger-capabilities.js";
import type { LedgerCorrectionInput, LedgerEntryView } from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import type { ReviewedCanonicalCandidateProfileCatalogResult } from "./profile-catalog.js";
import { LedgerEntryItem } from "./profile-ledger.js";
import { ledgerRoleGroups, plainLedgerText } from "./profile-ledger-model.js";
import { ledgerEntriesNear } from "./profile-ledger-near.js";
import { searchLedgerGroups } from "./profile-ledger-search.js";
import type { AddedLinePlaces } from "./review-added-line.js";

/**
 * The accomplishments of the career profile, corrected inside the review (#3869). A finding or a
 * line of the draft that is not accurate opens the entries behind it where the person is reading:
 * one read of the list serves every finding of the visit, and no page change is needed.
 */

/** What the review needs from its host to show and correct accomplishments in place. */
export interface ReviewAccomplishments {
  /** `loading` until the one read ends; `none` when no reviewed profile has a list. */
  readonly status: "loading" | "ready" | "none" | "failed";
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly busy: boolean;
  /** The last save failed; the entries are unchanged. */
  readonly problem?: string | undefined;
  /** Absent on a host that cannot save corrections: the entries are then read-only. */
  readonly correct?: ((corrections: readonly LedgerCorrectionInput[]) => void) | undefined;
  /** The reviewed profile the entries belong to, once read. */
  readonly profileId?: string | undefined;
}

/** The host capabilities the one read uses. */
export interface ReviewAccomplishmentsPort {
  readonly ledger?: LedgerCapabilities | undefined;
  readonly listReviewedCanonicalCandidateProfiles?:
    | ((workspaceId: string) => Promise<ReviewedCanonicalCandidateProfileCatalogResult>)
    | undefined;
  readonly getCanonicalCandidateProfile?:
    | ((
        profileId: string,
        version: number,
      ) => Promise<{ readonly facts: readonly CanonicalCandidateProfileFactResult[] }>)
    | undefined;
}

interface Loaded {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly ledgerVersion: number;
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
}

/**
 * Reads the newest reviewed profile's accomplishment list once per workspace, when `wanted` first
 * turns true, and saves corrections against the version it holds. Undefined on a host without the
 * list, so the review then shows no accomplishment control.
 */
export function useReviewAccomplishments(
  port: ReviewAccomplishmentsPort | null,
  workspaceId: string | undefined,
  wanted: boolean,
): ReviewAccomplishments | undefined {
  const ledger = port?.ledger;
  const listProfiles = port?.listReviewedCanonicalCandidateProfiles;
  const getProfile = port?.getCanonicalCandidateProfile;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [ended, setEnded] = useState<{ workspaceId: string; status: "none" | "failed" } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const available = ledger !== undefined && listProfiles !== undefined && workspaceId !== undefined;
  const held = loaded !== null && loaded.workspaceId === workspaceId;
  const over = ended !== null && ended.workspaceId === workspaceId;

  useEffect(() => {
    if (!available || !wanted || held || over) return;
    if (ledger === undefined || listProfiles === undefined || workspaceId === undefined) return;
    let current = true;
    void (async () => {
      try {
        const catalog = await listProfiles(workspaceId);
        const profile = [...catalog.profiles].sort((a, b) =>
          b.reviewedAt.localeCompare(a.reviewedAt),
        )[0];
        if (profile === undefined) {
          if (current) setEnded({ workspaceId, status: "none" });
          return;
        }
        // The role titles come from the profile's facts; the list is usable without them.
        const [result, record] = await Promise.all([
          ledger.getLedger(workspaceId, profile.profileId),
          getProfile === undefined
            ? undefined
            : getProfile(profile.profileId, profile.version).catch(() => undefined),
        ]);
        if (!current) return;
        const list = result.view?.ledger;
        if (list === undefined) setEnded({ workspaceId, status: "none" });
        else
          setLoaded({
            workspaceId,
            profileId: profile.profileId,
            ledgerVersion: list.version,
            entries: list.entries,
            facts: record?.facts ?? [],
          });
      } catch {
        if (current) setEnded({ workspaceId, status: "failed" });
      }
    })();
    return () => {
      current = false;
    };
  }, [available, wanted, held, over, ledger, listProfiles, getProfile, workspaceId]);

  const correctLedger = ledger?.correctLedger;
  const correct = useCallback(
    (corrections: readonly LedgerCorrectionInput[]) => {
      if (correctLedger === undefined || loaded === null) return;
      setBusy(true);
      setProblem(undefined);
      correctLedger(loaded.workspaceId, loaded.profileId, loaded.ledgerVersion, corrections)
        .then(
          (result) => {
            const list = result.view?.ledger;
            if (list !== undefined)
              setLoaded({ ...loaded, ledgerVersion: list.version, entries: list.entries });
          },
          () => setProblem(t`Your correction was not saved. Try again.`),
        )
        .finally(() => setBusy(false));
    },
    [correctLedger, loaded],
  );

  return useMemo(() => {
    if (!available) return undefined;
    if (!held || loaded === null) {
      return {
        status: over && ended !== null ? ended.status : "loading",
        entries: [],
        facts: [],
        busy: false,
      };
    }
    return {
      status: "ready",
      entries: loaded.entries,
      facts: loaded.facts,
      busy,
      problem,
      profileId: loaded.profileId,
      ...(correctLedger === undefined ? {} : { correct }),
    };
  }, [available, held, over, ended, loaded, busy, problem, correctLedger, correct]);
}

/** The most entries a search inside the review lists: it is a way to one entry, not the list. */
export const maximumReviewSearchEntries = 6;

/**
 * The accomplishments behind one line, shown under it. With no entry that matches the line, a
 * search over the whole list takes its place, so the person is never sent away empty-handed.
 */
const shortHeader = (header: string): string =>
  header.length > 70 ? `${header.slice(0, 69).trimEnd()}…` : header;

/**
 * Adds the entry to the draft as a line (#3877). The role it goes under is shown and can be
 * changed before adding (#3889): a draft's headers are not always clear enough to pick it alone.
 */
function AddLineControl({
  added,
  places,
  similar,
  onAdd,
}: {
  readonly added: boolean;
  readonly places: AddedLinePlaces | null;
  readonly similar: string | undefined;
  readonly onAdd: (afterBlockId?: string) => void;
}) {
  const selectId = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const roles = places?.options.filter(({ roleHeader }) => roleHeader !== undefined) ?? [];
  const afterBlockId = chosen ?? places?.suggested.afterBlockId;
  if (added)
    return (
      <p className="review-accomplishments-use">
        <span className="field-hint" role="status" aria-live="polite">
          {t`Added to the draft as your own line. Edit or remove it there, then decide the finding.`}
        </span>
      </p>
    );
  return (
    <div className="review-accomplishments-use">
      {similar === undefined ? null : (
        <p className="field-hint review-accomplishments-similar">
          {t`The draft already has a line close to this one: “${similar}”`}
        </p>
      )}
      {roles.length < 2 ? null : (
        <p className="review-accomplishments-place">
          <label htmlFor={selectId}>{t`Put it under`}</label>
          <select
            id={selectId}
            value={afterBlockId ?? ""}
            onChange={(event) => setChosen(event.target.value)}
          >
            {roles.map(({ afterBlockId: id, roleHeader }) => (
              <option key={id} value={id}>
                {shortHeader(roleHeader ?? "")}
              </option>
            ))}
          </select>
          {places?.matched === false && chosen === null ? (
            <span className="field-hint">{t`No role of the draft clearly matches. Check this choice.`}</span>
          ) : null}
        </p>
      )}
      <p>
        <button className="button button-outline" type="button" onClick={() => onAdd(afterBlockId)}>
          {t`Add this to the CV`}
        </button>
        <span className="field-hint" role="status" aria-live="polite">
          {roles.length < 2
            ? t`Adds a line under the matching role, in this entry's words. You can edit or remove it in the draft.`
            : t`Adds a line at the end of that role, in this entry's words. You can edit or remove it in the draft.`}
        </span>
      </p>
    </div>
  );
}

/**
 * Groups and their entries in the order of the match, closest first, so the entry a finding names
 * is the first one read whatever its role's place in the career.
 */
export function closestFirst<
  Group extends { readonly entries: readonly { readonly id: string }[] },
>(groups: readonly Group[], rank: ReadonlyMap<string, number>): Group[] {
  const of = (id: string) => rank.get(id) ?? Number.POSITIVE_INFINITY;
  return groups
    .map((group) => ({
      ...group,
      entries: [...group.entries].sort((a, b) => of(a.id) - of(b.id)),
    }))
    .sort((a, b) => of(a.entries[0]?.id ?? "") - of(b.entries[0]?.id ?? ""));
}

export function ReviewAccomplishmentsPanel({
  line,
  jobHeader,
  accomplishments,
  onClose,
  onOpenProfile,
  onUseWording,
  onAddLine,
  placesFor,
  similarLine,
  addedEntryIds,
  onNext,
}: {
  readonly line: string;
  /** The header of the job the line is under in the draft: its accomplishments come first. */
  readonly jobHeader?: string | undefined;
  readonly accomplishments: ReviewAccomplishments;
  readonly onClose: () => void;
  /** Opens the whole list on the career profile. */
  readonly onOpenProfile?: (() => void) | undefined;
  /** Puts an entry's wording in the draft line this panel is about, for the person to adjust. */
  readonly onUseWording?: ((text: string) => void) | undefined;
  /**
   * Adds a line built from an entry to the draft, under the role named by the entry's group
   * title: offered when the panel is about something the draft leaves out, so no line exists.
   */
  readonly onAddLine?:
    | ((entry: LedgerEntryView, roleTitle: string, afterBlockId?: string) => void)
    | undefined;
  /** The roles of the draft a line built from the entry can go under, and the suggested one. */
  readonly placesFor?:
    | ((entry: LedgerEntryView, roleTitle: string) => AddedLinePlaces | null)
    | undefined;
  /** A line of the draft that already says about what the entry says. */
  readonly similarLine?: ((entry: LedgerEntryView) => string | undefined) | undefined;
  /** The entries a line of the draft was already added from. */
  readonly addedEntryIds?: ReadonlySet<string> | undefined;
  /** Opens the accomplishments of the next finding that has some, so the person chains through. */
  readonly onNext?: (() => void) | undefined;
}) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [usedEntryId, setUsedEntryId] = useState<string | null>(null);
  const { status, entries, facts, busy, problem, correct } = accomplishments;
  const nearRank = useMemo(
    () =>
      new Map(
        ledgerEntriesNear(entries, line, { jobHeader, facts }).map(
          (id, rank) => [id, rank] as const,
        ),
      ),
    [entries, facts, jobHeader, line],
  );
  const nearIds = nearRank;
  const adding = onAddLine !== undefined;
  const searching = query.trim() !== "";
  const groups = searching
    ? searchLedgerGroups(ledgerRoleGroups(entries, facts), query)
    : closestFirst(
        ledgerRoleGroups(
          entries.filter(({ id }) => nearIds.has(id)),
          facts,
        ),
        nearRank,
      );
  const found = groups.reduce((total, group) => total + group.entries.length, 0);
  let room = searching ? maximumReviewSearchEntries : Number.POSITIVE_INFINITY;
  const shownGroups = groups.flatMap((group) => {
    const kept = group.entries.slice(0, Math.max(0, room));
    room -= kept.length;
    return kept.length === 0 ? [] : [{ ...group, entries: kept }];
  });
  return (
    <section className="review-accomplishments" aria-label={t`Accomplishments behind this line`}>
      <header className="review-accomplishments-head">
        <strong>
          {status === "ready" && !searching && nearIds.size > 0
            ? adding
              ? t`From your career profile, closest to what the draft leaves out`
              : t`From your career profile, closest to this line`
            : t`From your career profile`}
        </strong>
        <button className="button button-quiet" type="button" onClick={onClose}>
          {t`Close`}
        </button>
      </header>
      {status === "loading" ? (
        <p className="muted" role="status">
          <span className="profile-generation-spinner" aria-hidden="true" />{" "}
          {t`Loading your accomplishments…`}
        </p>
      ) : null}
      {status === "none" ? (
        <p className="muted">{t`Your reviewed career profile has no accomplishment list yet.`}</p>
      ) : null}
      {status === "failed" ? (
        <p className="problem" role="alert">{t`Your accomplishments could not be loaded.`}</p>
      ) : null}
      {problem === undefined ? null : (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {status !== "ready" ? null : (
        <>
          {!searching && nearIds.size === 0 ? (
            <p className="muted">{t`No accomplishment in your list matches this line. Search for a word of it.`}</p>
          ) : null}
          {!searching && nearIds.size > 0 ? (
            <p className="field-hint">
              {adding
                ? t`Add the one the finding names to the draft. If one is not accurate, correct it or mark it as wrong first.`
                : t`Correct the one that is not accurate, or mark it as wrong. It is saved to your career profile; a new review writes from the corrected list.`}
            </p>
          ) : null}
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
              {!searching
                ? ""
                : found > maximumReviewSearchEntries
                  ? t`First ${maximumReviewSearchEntries} of ${found} shown. Add a word to narrow it.`
                  : t`${found} found`}
            </span>
          </div>
          {shownGroups.map((group) => (
            <section key={group.subjectId} className="profile-ledger-role">
              <h4>{group.title}</h4>
              <ul className="profile-ledger-entries">
                {group.entries.map((entry) => (
                  <LedgerEntryItem
                    key={entry.id}
                    entry={entry}
                    entries={entries}
                    facts={facts}
                    busy={busy}
                    onCorrect={correct}
                    footer={
                      entry.review?.wrong === true ? null : onAddLine !== undefined ? (
                        <AddLineControl
                          added={addedEntryIds?.has(entry.id) === true}
                          places={placesFor?.(entry, group.title) ?? null}
                          similar={similarLine?.(entry)}
                          onAdd={(afterBlockId) => onAddLine(entry, group.title, afterBlockId)}
                        />
                      ) : onUseWording === undefined ? null : (
                        <p className="review-accomplishments-use">
                          <button
                            className="button button-outline"
                            type="button"
                            onClick={() => {
                              onUseWording(plainLedgerText(entry.action.value));
                              setUsedEntryId(entry.id);
                            }}
                          >{t`Use this wording in the CV line`}</button>
                          <span className="field-hint" role="status" aria-live="polite">
                            {usedEntryId === entry.id
                              ? t`The CV line now says this. Edit it there if needed, then decide the finding about it.`
                              : t`Replaces the line's text with what this entry says you did. You can still edit it.`}
                          </span>
                        </p>
                      )
                    }
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {onOpenProfile === undefined && onNext === undefined ? null : (
        <p className="review-accomplishments-foot">
          {onNext === undefined ? null : (
            <button className="button button-outline" type="button" onClick={onNext}>
              {t`Next finding with accomplishments`}
            </button>
          )}
          {onOpenProfile === undefined ? null : (
            <button className="button button-quiet" type="button" onClick={onOpenProfile}>
              {t`Leave the review and open the whole list in Career profile`}
            </button>
          )}
        </p>
      )}
    </section>
  );
}
