import type {
  CanonicalCandidateProfileFactCategory,
  CanonicalCandidateProfileIssueStatus,
} from "@draft-loop/domain";
import { resolveFactUsage } from "@draft-loop/domain/fact-usage";
import { t } from "@lingui/core/macro";
import { useEffect, useMemo, useRef, useState } from "react";
/**
 * The facts and issues of a Career profile as one plain list, for the simple displays: a fact reads
 * as text and one Edit opens its wording, its use and its source. The issues sit in their own tab
 * beside the facts instead of below them.
 */
import type {
  CanonicalCandidateProfileFactResult,
  CanonicalCandidateProfileIssueResult,
  CanonicalCandidateProfileRecordResult,
} from "./bridge.js";
import { PageSectionEntry } from "./page-sections.js";
import { describeReferencedFact, safeCanonicalCandidateProfileText } from "./profile-fact-text.js";
import {
  FactUsageSelect,
  factUsageLevelLabels,
  type ProfileFactUsageControls,
} from "./profile-fact-usage.js";
import { ProfilePointList } from "./profile-points.js";
import {
  factOriginLabel,
  humanizeProfileFieldLabel,
  omittedCategory,
  profileCategoryHeading,
  sourceCountLabel,
} from "./profile-presentation.js";
import { projectProfileFinish } from "./profile-review-finish.js";
import {
  profileFactCategoriesStartOpen,
  projectProfileFactCategories,
} from "./profile-review-navigation.js";

export interface ProfileDetailsProps {
  readonly record: CanonicalCandidateProfileRecordResult;
  readonly draftFacts: readonly CanonicalCandidateProfileFactResult[];
  readonly draftIssues: readonly CanonicalCandidateProfileIssueResult[];
  readonly editable: boolean;
  readonly busy: boolean;
  /** The version records a failed generation whose cause is shown in the outcome callout. */
  readonly failureRecorded?: boolean;
  /** Usage level controls (#2259). */
  readonly usage?: ProfileFactUsageControls | undefined;
  readonly onFactValueChange: (factId: string, value: string) => void;
  readonly onRemoveFact: (factId: string) => void;
  readonly onIssueStatusChange: (
    issueId: string,
    status: CanonicalCandidateProfileIssueStatus,
  ) => void;
  readonly onSave: () => void;
  readonly onFinish: () => void;
  /** The host lists accomplishments, so finishing starts that list too. */
  readonly listsAccomplishments?: boolean;
  /** Changes each time the page asks to see the issues, so the plain list opens and shows them. */
  readonly showIssuesRequest?: number;
}

export type PlainProfileView = "all" | "issues" | "unused";

type Usage = ProfileFactUsageControls | undefined;

/** Where a fact may be used, with its section's level when it has none of its own. */
function usageOf(fact: CanonicalCandidateProfileFactResult, usage: Usage) {
  return usage === undefined
    ? "cv"
    : resolveFactUsage(
        { schemaVersion: 1, sections: usage.view.sections, facts: usage.view.facts },
        fact,
      );
}

/** Groups facts by category, in the order the profile lists them. */
function groupFacts(facts: readonly CanonicalCandidateProfileFactResult[]) {
  const groups = new Map<
    CanonicalCandidateProfileFactCategory,
    CanonicalCandidateProfileFactResult[]
  >();
  for (const fact of facts) {
    const group = groups.get(fact.category);
    if (group === undefined) groups.set(fact.category, [fact]);
    else group.push(fact);
  }
  return [...groups.entries()];
}

/** An issue in the reader's words: a kind of fact no document gave is often simply not theirs. */
function plainIssueMessage(issue: CanonicalCandidateProfileIssueResult): string {
  const category = omittedCategory(issue);
  if (category === null) return safeCanonicalCandidateProfileText(issue.message);
  const heading = profileCategoryHeading(category);
  return t`Your documents give nothing under “${heading}”. That is fine if you have nothing to add.`;
}

function PlainFact({
  fact,
  editable,
  usage,
  onValueChange,
  onRemove,
}: {
  readonly fact: CanonicalCandidateProfileFactResult;
  readonly editable: boolean;
  readonly usage: Usage;
  readonly onValueChange: (value: string) => void;
  readonly onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const allowUrl = fact.category === "approved-link";
  const id = `profile-fact-${fact.id.replace(/[^A-Za-z0-9_-]/gu, "-")}`;
  const value = safeCanonicalCandidateProfileText(fact.value, allowUrl);
  const label = safeCanonicalCandidateProfileText(humanizeProfileFieldLabel(fact.field));
  const level = usageOf(fact, usage);
  // "Statement" names every free sentence, so it says nothing beside one.
  const shownLabel = fact.field.toLowerCase() === "statement" ? null : label;
  const sources = fact.provenance.length;
  const origin = factOriginLabel(fact.id);
  return (
    <li className="fact-row">
      <div className="fact-row-text">
        <p className="fact-row-value" id={`${id}-text`}>
          {value}
        </p>
        {shownLabel === null && origin === undefined && sources < 2 && level === "cv" ? null : (
          <p className="fact-row-meta">
            {shownLabel === null ? null : <span>{shownLabel}</span>}
            {origin === undefined ? null : <span>{origin}</span>}
            {sources < 2 ? null : <span>{sourceCountLabel(sources)}</span>}
            {level === "cv" ? null : (
              <span className={`fact-row-usage fact-row-usage-${level}`}>
                {factUsageLevelLabels()[level]}
              </span>
            )}
          </p>
        )}
      </div>
      <button
        className="button button-quiet fact-row-toggle"
        type="button"
        id={`${id}-toggle`}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-labelledby={`${id}-toggle ${id}-text`}
        onClick={() => setOpen(!open)}
      >
        {open ? t`Close` : editable ? t`Edit` : t`Details`}
      </button>
      {open ? (
        <div className="fact-row-panel" id={`${id}-panel`}>
          {editable ? (
            <label className="fact-row-field">
              <span>{t`Wording`}</span>
              <textarea
                rows={1}
                value={value}
                onChange={(event) => {
                  // A fact is one line: a pasted line break becomes a space.
                  const next = event.target.value.replace(/\s*\n\s*/gu, " ");
                  onValueChange(allowUrl ? next : safeCanonicalCandidateProfileText(next));
                }}
              />
            </label>
          ) : null}
          {usage === undefined ? null : (
            <div className="fact-row-field">
              <span aria-hidden="true">{t`Where this fact may be used`}</span>
              <FactUsageSelect fact={fact} label={value} controls={usage} />
            </div>
          )}
          <p className="fact-row-source">{t`Found in ${sourceCountLabel(sources)}`}</p>
          {editable ? (
            <button
              className="button button-quiet fact-row-remove"
              type="button"
              onClick={onRemove}
            >{t`Remove this fact`}</button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function PlainProfileDetails({
  record,
  draftFacts,
  draftIssues,
  editable,
  busy,
  failureRecorded = false,
  usage,
  onFactValueChange,
  onRemoveFact,
  onIssueStatusChange,
  onSave,
  onFinish,
  listsAccomplishments = false,
  showIssuesRequest = 0,
}: ProfileDetailsProps) {
  const [view, setView] = useState<PlainProfileView>("all");
  const [filter, setFilter] = useState("");
  const [baseOpen] = useState(() => profileFactCategoriesStartOpen(draftFacts.length));
  const [overrides, setOverrides] = useState<
    ReadonlyMap<CanonicalCandidateProfileFactCategory, boolean>
  >(() => new Map());
  const section = useRef<HTMLElement>(null);
  const answered = useRef(showIssuesRequest);
  useEffect(() => {
    if (answered.current === showIssuesRequest) return;
    answered.current = showIssuesRequest;
    setView("issues");
    section.current?.scrollIntoView({ block: "start" });
    section.current?.focus({ preventScroll: true });
  }, [showIssuesRequest]);

  const factsById = useMemo(() => new Map(draftFacts.map((fact) => [fact.id, fact])), [draftFacts]);
  const unused = draftFacts.filter((fact) => usageOf(fact, usage) === "never-say");
  const open = draftIssues.filter((issue) => issue.status === "open").length;
  // A tab that empties, such as after the last unused fact is used again, falls back to all facts.
  const shown =
    (view === "unused" && unused.length === 0) || (view === "issues" && draftIssues.length === 0)
      ? "all"
      : view;
  const listed = shown === "unused" ? unused : draftFacts;
  const projection = projectProfileFactCategories(
    groupFacts(listed),
    filter,
    baseOpen || shown === "unused",
    overrides,
  );
  const finish = projectProfileFinish({
    record,
    draftFacts,
    draftIssues,
    editable,
    keepOpenPoints: true,
    listsAccomplishments,
  });

  if (failureRecorded)
    return (
      <p className="profile-failure-note">{t`This version records a failed generation; its cause is shown above.`}</p>
    );

  const tabs: readonly {
    readonly view: PlainProfileView;
    readonly label: string;
    readonly count: number;
  }[] = [
    { view: "all", label: t`All facts`, count: draftFacts.length },
    ...(draftIssues.length === 0
      ? []
      : [
          open > 0
            ? { view: "issues" as const, label: t`To check`, count: open }
            : { view: "issues" as const, label: t`Checked`, count: draftIssues.length },
        ]),
    ...(unused.length === 0
      ? []
      : [{ view: "unused" as const, label: t`Never say`, count: unused.length }]),
  ];

  return (
    <>
      <section ref={section} className="plain-profile" aria-label={t`Your facts`} tabIndex={-1}>
        <div className="plain-profile-bar">
          <fieldset className="plain-profile-tabs" aria-label={t`Show`}>
            {tabs.map((tab) => (
              <button
                key={tab.view}
                className="plain-profile-tab"
                type="button"
                aria-pressed={shown === tab.view}
                onClick={() => setView(tab.view)}
              >
                {tab.label} <span className="plain-profile-count">{tab.count}</span>
              </button>
            ))}
          </fieldset>
          {shown === "issues" || listed.length === 0 ? null : (
            <input
              className="plain-profile-search"
              type="search"
              aria-label={t`Search your facts`}
              placeholder={t`Search your facts`}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
                setOverrides(new Map());
              }}
            />
          )}
        </div>
        {shown === "issues" ? (
          <ProfilePointList
            issues={draftIssues}
            describeMessage={plainIssueMessage}
            describeFacts={(issue) =>
              issue.factIds
                .map((factId) => describeReferencedFact(factsById.get(factId)))
                .join("; ")
            }
            editable={editable}
            onIssueStatusChange={onIssueStatusChange}
          />
        ) : listed.length === 0 ? (
          <p className="profile-empty">{t`No facts are recorded in this version.`}</p>
        ) : (
          <>
            {projection.filtering ? (
              <p className="plain-profile-matches" role="status">
                {projection.matchCount === 0
                  ? t`No fact matches your search.`
                  : t`${projection.matchCount} of ${projection.totalCount} facts`}
              </p>
            ) : null}
            {projection.categories.map((group) => (
              <details
                className="fact-group"
                key={group.category}
                id={`profile-${group.category}`}
                open={group.open}
                onToggle={(event) => {
                  const next = event.currentTarget.open;
                  setOverrides((current) =>
                    (current.get(group.category) ?? group.open) === next
                      ? current
                      : new Map(current).set(group.category, next),
                  );
                }}
              >
                <PageSectionEntry
                  id={`profile-${group.category}`}
                  title={profileCategoryHeading(group.category)}
                  count={group.facts.length}
                />
                <summary>
                  <h3>{profileCategoryHeading(group.category)}</h3>
                  <span className="plain-profile-count">{group.facts.length}</span>
                </summary>
                <ul className="fact-rows">
                  {group.facts.map((fact) => (
                    <PlainFact
                      key={fact.id}
                      fact={fact}
                      editable={editable}
                      usage={usage}
                      onValueChange={(value) => onFactValueChange(fact.id, value)}
                      onRemove={() => onRemoveFact(fact.id)}
                    />
                  ))}
                </ul>
              </details>
            ))}
          </>
        )}
      </section>
      {/* The box at the top finishes too; this bar keeps an unsaved change in sight of the list. */}
      {finish.kind === "ready" && finish.changed ? (
        <section className="unsaved-bar" aria-label={t`Unsaved changes`}>
          <p role="status">{t`Your changes are not saved yet.`}</p>
          <button className="button button-outline" type="button" disabled={busy} onClick={onSave}>
            {t`Save for later`}
          </button>
          <button
            className="button button-primary"
            type="button"
            disabled={busy}
            onClick={onFinish}
          >
            {busy ? t`Finishing…` : finish.actionLabel}
          </button>
        </section>
      ) : null}
    </>
  );
}
