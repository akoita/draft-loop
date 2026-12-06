import { t } from "@lingui/core/macro";
/**
 * The Accomplishments section of the career profile (#3526): the accomplishment ledger of the
 * reviewed profile, grouped by role. Each accomplishment shows the candidate's part, its scale,
 * its outcome and why it mattered; a quoted value shows the evidence's words, an inferred one is
 * labelled. Read only: corrections come later (#3527). Listing them asks the worker for a build,
 * which counts as one model call, so it starts only when the person presses the button.
 */

import { useCallback, useEffect, useId, useState } from "react";
import type { LedgerCapabilities } from "./accomplishment-ledger-capabilities.js";
import type {
  LedgerEntryView,
  LedgerFieldView,
  LedgerScreenView,
} from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import {
  ledgerBuildMessage,
  ledgerBuildPending,
  ledgerPartLabels,
  ledgerRoleGroups,
  ledgerStrengthLabels,
} from "./profile-ledger-model.js";

/** How often the section reads again while a build waits, and for how long at most. */
const pendingReadMs = 5_000;
const maximumPendingReads = 60;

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

interface LedgerRead {
  readonly scope: string;
  readonly view: LedgerScreenView | null;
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
    if (!pending || reads >= maximumPendingReads) return;
    const timer = setTimeout(() => setReads((count) => count + 1), pendingReadMs);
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

  return (
    <ProfileLedgerView
      view={shown === null ? undefined : shown.view}
      facts={facts}
      reviewed={reviewed}
      busy={busy}
      problem={problem}
      onBuild={build}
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
}

/** What the section shows for one read, without reading: tested by rendering it. */
export function ProfileLedgerView({
  view,
  facts,
  reviewed,
  busy,
  problem,
  onBuild,
}: ProfileLedgerViewProps) {
  const id = useId();
  const read = view !== undefined;
  const pending = ledgerBuildPending(view);
  const ledger = view?.ledger;
  const message = view === null || view === undefined ? undefined : ledgerBuildMessage(view);
  // A build is offered for a reviewed profile with no list, a stale list or a failed build.
  const offerBuild =
    read && reviewed && (ledger === undefined || view?.stale === true || pending || failed(view));
  const buildLabel = ledger === undefined ? t`List my accomplishments` : t`Update the list`;

  return (
    <section className="profile-ledger" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>{t`Accomplishments`}</h3>
      <p className="muted">{t`What your evidence supports, role by role. A quoted value shows your evidence's own words; an inferred one is labelled.`}</p>
      {problem === undefined ? null : (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <p className="profile-ledger-status" role="status" aria-live="polite">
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
          <span className="field-hint">{t`Counts as one model call.`}</span>
        </div>
      ) : null}
      {ledger === undefined ? null : <LedgerRoles entries={ledger.entries} facts={facts} />}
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
}: {
  readonly entries: readonly LedgerEntryView[];
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
}) {
  if (entries.length === 0) {
    return <p className="muted">{t`Your evidence names no accomplishments yet.`}</p>;
  }
  const parts = ledgerPartLabels();
  const strengths = ledgerStrengthLabels();
  return (
    <div className="profile-ledger-roles">
      {ledgerRoleGroups(entries, facts).map((group) => (
        <section key={group.subjectId} className="profile-ledger-role">
          <h4>{group.title}</h4>
          <ul className="profile-ledger-entries">
            {group.entries.map((entry) => (
              <li key={entry.id} className="profile-ledger-entry">
                <p className="profile-ledger-action">
                  <LedgerValue field={entry.action} />{" "}
                  <span className="profile-ledger-tag">{strengths[entry.strength]}</span>
                </p>
                <dl>
                  <dt>{t`Your part`}</dt>
                  <dd>
                    <LedgerValue field={{ ...entry.part, value: parts[entry.part.value] }} />
                  </dd>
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
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function LedgerValue({ field }: { readonly field: LedgerFieldView }) {
  return (
    <span className="profile-ledger-value">
      {field.value}
      {field.quote === undefined ? (
        <>
          {" "}
          <span className="profile-ledger-tag">{t`Inferred`}</span>
        </>
      ) : (
        <q className="profile-ledger-quote">{field.quote}</q>
      )}
    </span>
  );
}
