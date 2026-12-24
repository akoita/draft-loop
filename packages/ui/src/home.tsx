import { t } from "@lingui/core/macro";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import {
  type ApplicationAction,
  type ApplicationActionNotice,
  applicationActionErrorNotice,
  applicationActionSuccessNotice,
  applicationDeleteConfirmation,
  applicationDeleteExplanation,
  canDeleteApplication,
  partitionApplications,
} from "./application-archive-model.js";
import {
  type ApplicationSummaryView,
  normalizeApplicationDisplayName,
} from "./application-contract.js";
import type { ApplicationFolderView } from "./application-folder-contract.js";
import {
  type ApplicationImportNotice,
  applicationImportErrorNotice,
  applicationImportExplanation,
  applicationImportSuccessNotice,
} from "./application-import-model.js";
import {
  applicationRenameFailureMessage,
  invalidApplicationNameMessage,
  needsApplicationName,
} from "./application-name-model.js";
import { HomeConversationStart } from "./career-conversation-start.js";
import {
  type CareerEvidenceCapabilities,
  type CareerEvidenceStatus,
  loadCareerEvidenceStatus,
} from "./career-evidence.js";
import { CareerPanel } from "./career-panel.js";
import { FirstRunQuestion } from "./first-run-question.js";
import { GettingStarted } from "./getting-started.js";
import {
  type ApplicationListView,
  ApplicationsTable,
  ApplicationsToolbar,
} from "./home-applications-view.js";
import {
  type FolderPreferences,
  folderErrorMessage,
  folderMoveNotice,
  folderSections,
  moveTargets,
  noFolderLabel,
  readFolderPreferences,
  writeFolderPreferences,
} from "./home-folder-model.js";
import {
  FolderBar,
  FolderSectionHead,
  type HomeFolderActions,
  MoveToItems,
} from "./home-folders.js";
import {
  type ApplicationListQuery,
  applicationQueryNarrows,
  applicationStatusCounts,
  defaultApplicationListQuery,
  queryApplications,
  showApplicationToolbar,
} from "./home-list-model.js";
import {
  browserPreferenceStorage,
  readApplicationListPreferences,
  writeApplicationListPreferences,
} from "./home-list-preferences.js";
import {
  applicationActivityText,
  applicationChosenRunText,
  applicationRequirementsText,
  applicationRunningLabel,
  applicationRunText,
  applicationsByActivity,
  evidencePresentation,
  type HomeApplicationsState,
  type HomeProfileStatus,
  type HomeTone,
  homeApplications,
  onlyDefaultApplication,
  profileGenerationPresentation,
  profileStatusPresentation,
  readHomeProfile,
} from "./home-model.js";
import { HostHomeEvidence } from "./host-panels.js";
import { useInlineRename } from "./inline-rename.js";
import { safeKnowledgeBaseDisplayName } from "./knowledge.js";
import type { HostApplicationCapabilities, HostProfileCapabilities } from "./native.js";
import { onNeedsYouRequest, requestNeedsYou } from "./needs-you-request.js";
import { NewApplicationDialog } from "./new-application-form.js";
import { applicationCardStatus } from "./next-step.js";
import {
  ProfileSuggestionsNote,
  usePendingFactSuggestionCount,
} from "./profile-fact-suggestions.js";
import {
  loadProfileFreshness,
  type ProfileFreshnessPresentation,
  profileFreshnessPresentation,
} from "./profile-freshness.js";
import type { ProfileFreshnessResult } from "./profile-freshness-contract.js";
import {
  type ProfileGenerationActivity,
  ProfileGenerationSummary,
} from "./profile-generation-progress.js";
import { PencilIcon } from "./workspace-title.js";

/**
 * Focus lands on the location line of a screen when it opens or is returned to, so assistive
 * technology says where. It does not scroll: a page returned to keeps its scroll position.
 */
function useFocusOnOpen(ref: RefObject<HTMLElement | null>): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the ref object is stable and focus moves once per screen.
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
}

/** The Back action of a screen: the page it returns to. */
export interface WorkspaceBack {
  /** The name of the page Back returns to, such as "Home" or an application's name. */
  readonly label: string;
  readonly onBack: () => void;
}

interface WorkspaceLocationProps {
  /** The name of the screen; shown as the current page. */
  readonly current: string;
  /** Present on every screen but Home: returns to the page the person came from. */
  readonly back?: WorkspaceBack;
  /** Names the screen with the page heading, for a screen with no other title. */
  readonly asHeading?: boolean;
  /** Double-clicking the heading starts renaming what it names. */
  readonly onHeadingDoubleClick?: () => void;
}

/** "← Previous page": returns to the page the person came from. */
export function WorkspaceBackButton({ back }: { readonly back: WorkspaceBack }) {
  return (
    <button
      className="button button-toolbar home-back"
      type="button"
      title={t`Back to ${back.label}`}
      aria-label={t`Back to ${back.label}`}
      onClick={back.onBack}
    >
      <span aria-hidden="true">←</span> <span className="home-back-label">{back.label}</span>
    </button>
  );
}

/** "← Previous page / Current screen": the way back, and the screen's label. */
export function WorkspaceLocation({
  current,
  back,
  asHeading = false,
  onHeadingDoubleClick,
}: WorkspaceLocationProps) {
  const ref = useRef<HTMLElement>(null);
  useFocusOnOpen(ref);
  return (
    <nav ref={ref} className="home-location" aria-label={t`Workspace location`} tabIndex={-1}>
      {back === undefined ? null : <WorkspaceBackButton back={back} />}
      {asHeading ? (
        <h1
          className="home-location-current"
          title={current}
          aria-current="page"
          onDoubleClick={onHeadingDoubleClick}
        >
          {current}
        </h1>
      ) : (
        <span className="home-location-current" aria-current="page">
          {current}
        </span>
      )}
    </nav>
  );
}

export function Chip({
  tone,
  children,
}: {
  readonly tone: HomeTone;
  readonly children: ReactNode;
}) {
  return <span className={`home-chip home-chip-${tone}`}>{children}</span>;
}

/** One compact line saying whether the reviewed profile is current; its action opens the profile. */
export function ProfileFreshnessNote({
  presentation,
  disabled = false,
  onAction,
}: {
  readonly presentation: ProfileFreshnessPresentation;
  readonly disabled?: boolean;
  readonly onAction: () => void;
}) {
  return (
    <div className={`home-freshness home-freshness-${presentation.tone}`}>
      <p className="home-freshness-text">{presentation.text}</p>
      {presentation.action === undefined ? null : (
        <button
          className="button button-quiet home-freshness-action"
          type="button"
          disabled={disabled}
          onClick={onAction}
        >
          {presentation.action}
        </button>
      )}
    </div>
  );
}

/** What a card can do besides opening; each action is absent when the host cannot do it. */
export interface ApplicationCardActions {
  /** Archives an active application, or restores an archived one. */
  readonly onArchive?: () => void;
  /** Stores a new name; the card's name is edited in place with the pencil beside it. */
  readonly onRename?: (name: string) => Promise<void>;
  /** Asks to delete; present only for an application that can be deleted. */
  readonly onRequestDelete?: () => void;
  readonly onConfirmDelete?: () => void;
  readonly onCancelDelete?: () => void;
  /** True while the delete confirmation is showing on this card. */
  readonly confirmingDelete?: boolean;
  /** True while an action on this card, or anything else in the workspace, is running. */
  readonly busy?: boolean;
  /** Move to entries for the card's "⋯" menu; absent on a host without folders. */
  readonly moveTargets?: readonly { readonly label: string; readonly onMove: () => void }[];
}

export function ApplicationCard({
  application,
  now,
  onOpen,
  actions = {},
  running = false,
}: {
  readonly application: ApplicationSummaryView;
  readonly now: Date;
  readonly onOpen: (application: ApplicationSummaryView) => void;
  readonly actions?: ApplicationCardActions;
  /** True while this application's review is running; the card says so in place of its status. */
  readonly running?: boolean;
}) {
  const metaId = `application-meta-${application.id}`;
  const archived = application.archivedAt !== null;
  const { onArchive, onRename, onRequestDelete, onConfirmDelete, onCancelDelete } = actions;
  const busy = actions.busy === true;
  const inputId = `application-name-input-${application.id}`;
  const renameButtonId = `application-rename-${application.id}`;
  const errorId = `application-name-error-${application.id}`;
  const rename = useInlineRename({
    name: application.name,
    normalize: normalizeApplicationDisplayName,
    invalidMessage: invalidApplicationNameMessage(),
    failureMessage: applicationRenameFailureMessage(),
    onRename,
    inputId,
    buttonId: renameButtonId,
  });
  const nudge = onRename !== undefined && !rename.editing && needsApplicationName(application);
  const chosenRunText = applicationChosenRunText(application);
  const requirementsText = applicationRequirementsText(application);
  return (
    <li className={archived ? "application-card application-card-archived" : "application-card"}>
      <div className="application-card-head">
        {rename.editing ? (
          <div className="application-card-rename">
            <input
              id={inputId}
              className="application-card-name-input"
              type="text"
              value={rename.draft}
              readOnly={rename.busy}
              aria-busy={rename.busy ? true : undefined}
              aria-label={t`Application name`}
              aria-invalid={rename.errorMessage === null ? undefined : true}
              aria-describedby={rename.errorMessage === null ? undefined : errorId}
              onChange={(event) => rename.change(event.target.value)}
              onKeyDown={rename.onKeyDown}
              onBlur={() => {
                if (!rename.busy) rename.commit();
              }}
            />
            {rename.errorMessage === null ? null : (
              <p className="setup-blocker" id={errorId} role="alert">
                {rename.errorMessage}
              </p>
            )}
          </div>
        ) : (
          <div className="application-card-title workspace-title-editable">
            <h3>
              <button
                className="application-card-open"
                type="button"
                aria-describedby={metaId}
                title={application.name}
                onClick={() => onOpen(application)}
              >
                {application.name}
              </button>
            </h3>
            {onRename === undefined ? null : (
              <button
                id={renameButtonId}
                className="workspace-title-edit-button"
                type="button"
                disabled={busy}
                aria-label={t`Rename ${application.name}`}
                title={t`Rename`}
                onClick={() => rename.start()}
              >
                <PencilIcon />
              </button>
            )}
          </div>
        )}
        {running ? (
          <Chip tone="progress">{applicationRunningLabel()}</Chip>
        ) : (
          <Chip tone={applicationCardStatus(application).tone}>
            {applicationCardStatus(application).label}
          </Chip>
        )}
      </div>
      <p className="application-card-meta" id={metaId}>
        <span title={application.updatedAt}>
          {applicationActivityText(application.updatedAt, now)}
        </span>
        <span aria-hidden="true"> · </span>
        <span>{applicationRunText(application.runCount)}</span>
        {requirementsText === null ? null : (
          <>
            <span aria-hidden="true"> · </span>
            <span className="application-card-requirements">{requirementsText}</span>
          </>
        )}
        {chosenRunText === null ? null : (
          <>
            <span aria-hidden="true"> · </span>
            <span className="application-card-chosen-run">{chosenRunText}</span>
          </>
        )}
        {application.isDefault ? (
          <>
            <span aria-hidden="true"> · </span>
            <span>{t`Original workspace job`}</span>
          </>
        ) : null}
      </p>
      {nudge ? (
        <div className="application-card-nudge">
          <p>
            {application.suggestedName === null
              ? t`Give it a name you will recognise, such as the role and the company.`
              : t`Give it a name you will recognise, such as “${application.suggestedName}”.`}
          </p>
          <button
            className="button button-outline"
            type="button"
            disabled={busy}
            onClick={() => rename.start(application.suggestedName ?? application.name)}
          >{t`Name it`}</button>
        </div>
      ) : null}
      {actions.confirmingDelete === true && onConfirmDelete !== undefined ? (
        <fieldset className="application-card-confirm">
          <legend>{applicationDeleteConfirmation(application.name)}</legend>
          <div className="application-card-actions">
            <button
              className="button button-danger"
              type="button"
              disabled={busy}
              onClick={onConfirmDelete}
            >{t`Delete`}</button>
            <button
              className="button button-outline"
              type="button"
              disabled={busy}
              onClick={onCancelDelete}
            >{t`Cancel`}</button>
          </div>
        </fieldset>
      ) : (
        <div className="application-card-actions">
          {/* The name opens the application too, but reads as a title; this says it out loud. */}
          <button
            className="button button-outline"
            type="button"
            aria-label={t`Open ${application.name}`}
            onClick={() => onOpen(application)}
          >{t`Open`}</button>
          {onArchive === undefined ? null : (
            <button
              className="button button-outline"
              type="button"
              disabled={busy}
              aria-label={`${archived ? t`Restore` : t`Archive`} ${application.name}`}
              onClick={onArchive}
            >
              {archived ? t`Restore` : t`Archive`}
            </button>
          )}
          {onRequestDelete === undefined ? null : (
            <button
              className="button button-danger"
              type="button"
              disabled={busy}
              aria-label={t`Delete ${application.name}`}
              onClick={onRequestDelete}
            >{t`Delete`}</button>
          )}
          {actions.moveTargets === undefined || actions.moveTargets.length === 0 ? null : (
            <details className="applications-row-menu">
              <summary aria-label={t`More actions for ${application.name}`}>⋯</summary>
              <div className="applications-row-menu-items">
                <MoveToItems name={application.name} targets={actions.moveTargets} busy={busy} />
              </div>
            </details>
          )}
        </div>
      )}
    </li>
  );
}

/** How many applications Home lists before it points to the Applications page. */
const recentApplicationLimit = 5;

function ApplicationsList({
  state,
  now,
  onOpen,
  onArchive,
  onRename,
  onDelete,
  busyApplicationId = null,
  runningApplicationId = null,
  disabled = false,
  initialShowArchived = false,
  initialQuery,
  initialView,
  folders,
  initialFolderPreferences,
  onShowAll,
}: {
  readonly state: HomeApplicationsState;
  readonly now: Date;
  readonly onOpen: (application: ApplicationSummaryView) => void;
  readonly onArchive?:
    | ((application: ApplicationSummaryView, archived: boolean) => void)
    | undefined;
  readonly onRename?:
    | ((application: ApplicationSummaryView, name: string) => Promise<void>)
    | undefined;
  readonly onDelete?: ((application: ApplicationSummaryView) => void) | undefined;
  readonly busyApplicationId?: string | null;
  readonly runningApplicationId?: string | null;
  readonly disabled?: boolean;
  readonly initialShowArchived?: boolean;
  readonly initialQuery?: ApplicationListQuery;
  readonly initialView?: ApplicationListView;
  readonly folders?: HomeFolderActions | undefined;
  readonly initialFolderPreferences?: FolderPreferences | undefined;
  /** Present on Home, which lists the latest few; opens the page that lists them all. */
  readonly onShowAll?: (() => void) | undefined;
}) {
  const [showArchived, setShowArchived] = useState(initialShowArchived);
  const [folderPreferences, setFolderPreferences] = useState(
    () => initialFolderPreferences ?? readFolderPreferences(browserPreferenceStorage()),
  );
  const changeFolderPreferences = (next: FolderPreferences) => {
    setFolderPreferences(next);
    writeFolderPreferences(browserPreferenceStorage(), next);
  };
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  // View and sort come back from this device; search and status filter start empty.
  const [stored] = useState(() => readApplicationListPreferences(browserPreferenceStorage()));
  const [query, setQuery] = useState(
    () => initialQuery ?? { ...defaultApplicationListQuery, sort: stored.sort },
  );
  const [view, setView] = useState(() => initialView ?? stored.view);
  const listTop = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      onNeedsYouRequest(() => {
        setQuery((current) => ({ ...current, search: "", status: "needs-you" }));
        listTop.current?.scrollIntoView({ block: "nearest" });
      }),
    [],
  );
  const changeQuery = (next: ApplicationListQuery) => {
    setQuery(next);
    if (next.sort !== query.sort) {
      writeApplicationListPreferences(browserPreferenceStorage(), { view, sort: next.sort });
    }
  };
  const changeView = (next: ApplicationListView) => {
    setView(next);
    writeApplicationListPreferences(browserPreferenceStorage(), { view: next, sort: query.sort });
  };
  if (state.status === "loading") {
    return <p className="empty-state" role="status">{t`Loading applications…`}</p>;
  }
  if (state.status === "unavailable") {
    return (
      <p
        className="empty-state"
        role="alert"
      >{t`The applications could not be read. Close and reopen the workspace to try again.`}</p>
    );
  }
  const { active, archived } = partitionApplications(
    applicationsByActivity(homeApplications(state.applications)),
  );
  // Below the threshold the panel is today's card grid, in activity order, with no toolbar.
  // A guidance link can ask for Needs you on a short list; the toolbar then shows, to clear it.
  const toolbar =
    showApplicationToolbar(active.length + archived.length) || query.status === "needs-you";
  const shownQuery = toolbar ? query : defaultApplicationListQuery;
  const shownView = toolbar ? view : "cards";
  const shownActive = queryApplications(active, shownQuery);
  const shownArchived = queryApplications(archived, shownQuery);
  const actionsFor = (application: ApplicationSummaryView): ApplicationCardActions => {
    const isArchived = application.archivedAt !== null;
    return {
      ...(folders === undefined
        ? {}
        : {
            moveTargets: moveTargets(application, folders.folders).map((target) => ({
              label: target.label,
              onMove: () => folders.onMove(application, target.folderId),
            })),
          }),
      // The application whose review is running cannot be archived, deleted or moved meanwhile.
      busy: disabled || busyApplicationId !== null || application.id === runningApplicationId,
      confirmingDelete: confirmingId === application.id,
      ...(onArchive === undefined ? {} : { onArchive: () => onArchive(application, !isArchived) }),
      ...(onRename === undefined
        ? {}
        : { onRename: (name: string) => onRename(application, name) }),
      ...(onDelete === undefined || !canDeleteApplication(application)
        ? {}
        : {
            onRequestDelete: () => setConfirmingId(application.id),
            onConfirmDelete: () => {
              setConfirmingId(null);
              onDelete(application);
            },
            onCancelDelete: () => setConfirmingId(null),
          }),
    };
  };
  const card = (application: ApplicationSummaryView) => (
    <ApplicationCard
      key={application.id}
      application={application}
      now={now}
      onOpen={onOpen}
      actions={actionsFor(application)}
      running={application.id === runningApplicationId}
    />
  );
  const statusChip = (application: ApplicationSummaryView) =>
    application.id === runningApplicationId ? (
      <Chip tone="progress">{applicationRunningLabel()}</Chip>
    ) : (
      <Chip tone={applicationCardStatus(application).tone}>
        {applicationCardStatus(application).label}
      </Chip>
    );
  if (onShowAll !== undefined) {
    const more =
      active.length > recentApplicationLimit ||
      archived.length > 0 ||
      (folders !== undefined && folders.folders.length > 0);
    return (
      <>
        {active.length === 0 ? (
          <p className="empty-state home-empty-applications">
            {archived.length === 0
              ? t`No applications yet. Start a new application for the job you are applying for. It uses your career profile and evidence.`
              : t`Every application is archived. Start a new application, or restore one from the full list.`}
          </p>
        ) : (
          <ApplicationsTable
            applications={active.slice(0, recentApplicationLimit)}
            label={t`Applications`}
            now={now}
            onOpen={onOpen}
            actionsFor={actionsFor}
            status={statusChip}
            deleteConfirmation={applicationDeleteConfirmation}
            compact
          />
        )}
        {more ? (
          <button type="button" className="link-action home-show-all" onClick={onShowAll}>
            {t`Show all applications`}
          </button>
        ) : null}
      </>
    );
  }
  const group = (list: readonly ApplicationSummaryView[], label: string) =>
    shownView === "list" ? (
      <ApplicationsTable
        applications={list}
        label={label}
        now={now}
        onOpen={onOpen}
        actionsFor={actionsFor}
        status={statusChip}
        deleteConfirmation={applicationDeleteConfirmation}
      />
    ) : (
      <ul className="application-list" aria-label={label}>
        {list.map(card)}
      </ul>
    );
  const narrowedToNothing =
    applicationQueryNarrows(shownQuery) && active.length > 0 && shownActive.length === 0;
  const grouped =
    folders !== undefined && folders.folders.length > 0 && folderPreferences.grouping === "folders";
  const toggleFolded = (key: string) =>
    changeFolderPreferences({
      ...folderPreferences,
      folded: folderPreferences.folded.includes(key)
        ? folderPreferences.folded.filter((folded) => folded !== key)
        : [...folderPreferences.folded, key],
    });
  const activeGroups =
    folders !== undefined && grouped
      ? folderSections(shownActive, folders.folders, applicationQueryNarrows(shownQuery)).map(
          (section) => {
            const folded = folderPreferences.folded.includes(section.key);
            const bodyId = `application-folder-body-${section.key}`;
            return (
              <section className="application-folder" key={section.key}>
                <FolderSectionHead
                  section={section}
                  folded={folded}
                  bodyId={bodyId}
                  disabled={disabled}
                  onToggle={() => toggleFolded(section.key)}
                  onRename={folders.onRename}
                  onDelete={folders.onDelete}
                />
                {folded ? null : (
                  <div id={bodyId}>
                    {section.applications.length === 0 ? (
                      <p className="home-card-copy">{t`Empty. Use Move to in an application's ⋯ menu to put it here.`}</p>
                    ) : (
                      group(section.applications, section.folder?.name ?? noFolderLabel())
                    )}
                  </div>
                )}
              </section>
            );
          },
        )
      : shownActive.length === 0
        ? null
        : group(shownActive, t`Applications`);
  return (
    <>
      <div ref={listTop} />
      {toolbar ? (
        <ApplicationsToolbar
          query={query}
          view={view}
          counts={applicationStatusCounts(active, query.search)}
          onQuery={changeQuery}
          onView={changeView}
        />
      ) : null}
      {folders === undefined ? null : (
        <FolderBar
          grouping={folderPreferences.grouping}
          hasFolders={folders.folders.length > 0}
          disabled={disabled}
          onGrouping={(grouping) => changeFolderPreferences({ ...folderPreferences, grouping })}
          onCreate={folders.onCreate}
        />
      )}
      {activeGroups}
      {narrowedToNothing ? (
        <div className="empty-state home-empty-applications" role="status">
          <p>
            {shownQuery.status === "needs-you" && shownQuery.search.trim() === ""
              ? t`No application needs you right now.`
              : t`No application matches this search or filter.`}
          </p>
          <button
            className="button button-outline"
            type="button"
            onClick={() => setQuery({ ...query, search: "", status: "all" })}
          >{t`Clear search and filter`}</button>
        </div>
      ) : null}
      {active.length === 0 && archived.length === 0 ? (
        <p className="empty-state home-empty-applications">{t`No applications yet. Start a new application for the job you are applying for. It uses your career profile and evidence.`}</p>
      ) : active.length === 0 && archived.length > 0 ? (
        <p className="empty-state home-empty-applications">{t`Every application is archived. Start a new application, or restore one below.`}</p>
      ) : archived.length === 0 && onlyDefaultApplication(active) ? (
        <p className="empty-state home-empty-applications">{t`Applying for another role? Start a new application. It reuses your career profile and evidence, so you do not generate them again.`}</p>
      ) : null}
      {archived.length === 0 ? null : (
        <div className="home-archived-applications">
          <button
            className="button button-outline"
            type="button"
            aria-expanded={showArchived}
            aria-controls="home-archived-applications"
            onClick={() => setShowArchived((shown) => !shown)}
          >
            {showArchived ? t`Hide archived` : t`Show archived (${shownArchived.length})`}
          </button>
          {showArchived ? (
            <div id="home-archived-applications" className="home-archived-applications-body">
              {group(shownArchived, t`Archived applications`)}
              {onDelete === undefined ? null : (
                <p className="home-card-copy">{applicationDeleteExplanation()}</p>
              )}
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

/** Home, and the Applications and Settings pages that read the same workspace data. */
export type HomeSection = "home" | "applications" | "settings";

export interface HomeViewProps {
  /** The page shown: Home, or one of the two pages that share its data. */
  readonly section?: HomeSection;
  readonly workspaceTitle: ReactNode;
  readonly profile: HomeProfileStatus;
  readonly evidence: CareerEvidenceStatus;
  /** Evidence files stored with the workspace itself, used when no knowledge base is selected. */
  readonly legacyEvidenceSourceCount: number;
  readonly applications: HomeApplicationsState;
  readonly now: Date;
  readonly errorMessage?: string | null;
  /**
   * Disables the actions that change applications (new, import, archive, delete) while a
   * workspace operation runs. Moving between pages always stays available.
   */
  readonly disabled?: boolean;
  /** Says why those actions are disabled; shown only while they are. */
  readonly disabledReason?: string | null;
  /** The profile generation running on the profile page, shown on the Career profile card. */
  readonly profileGeneration?: ProfileGenerationActivity | null;
  /** The application whose review is running, marked on its card. */
  readonly runningApplicationId?: string | null;
  /** The profile freshness line (up to date, update available, review pending, not generated). */
  readonly profileFreshness?: ReactNode;
  /** The count of suggested profile updates waiting for the person (#3069). */
  readonly profileSuggestions?: ReactNode;
  /** The workspace-level settings: model pair, writing policy. */
  readonly settings?: ReactNode;
  /** Present when the host can create applications. */
  readonly onNewApplication?: () => void;
  /** Present when the host can import another workspace as an application. */
  readonly onImportApplication?: () => void;
  /** True while the folder picker or the import is running. */
  readonly importing?: boolean;
  /** The outcome of the last import: what it copied, or why it was refused. */
  readonly importNotice?: ApplicationImportNotice | null;
  /** Present when the host can archive and restore applications. */
  readonly onArchiveApplication?: (application: ApplicationSummaryView, archived: boolean) => void;
  /** Present when the host can rename applications; rejects with the message to show. */
  readonly onRenameApplication?: (
    application: ApplicationSummaryView,
    name: string,
  ) => Promise<void>;
  /** Present when the host can delete applications; called after the person confirmed. */
  readonly onDeleteApplication?: (application: ApplicationSummaryView) => void;
  /** The application an archive, restore or delete is running on. */
  readonly busyApplicationId?: string | null;
  /** The outcome of the last archive, restore or delete. */
  readonly applicationNotice?: ApplicationActionNotice | null;
  /** Opens the archived applications on first render; for tests and previews. */
  readonly initialShowArchived?: boolean;
  /** The search, status filter and sort the applications list starts with. */
  readonly initialApplicationQuery?: ApplicationListQuery;
  /** Cards or List; the toolbar switches it once there are more than six applications. */
  readonly initialApplicationView?: ApplicationListView;
  /** Folders and what Home can do with them; absent on a host without folders. */
  readonly folders?: HomeFolderActions;
  /** Grouping and folded sections to start with instead of this device's; for tests. */
  readonly initialFolderPreferences?: FolderPreferences;
  readonly onOpenApplication: (application: ApplicationSummaryView) => void;
  /** Opens the Applications page, which lists every application. */
  readonly onOpenApplications: () => void;
  readonly onManageProfile: () => void;
  readonly onManageEvidence: () => void;
}

/** The landing page of an open workspace: what it holds once, and the applications inside it. */
export function HomeView({
  section = "home",
  workspaceTitle,
  profile,
  evidence,
  legacyEvidenceSourceCount,
  applications,
  now,
  errorMessage = null,
  disabled = false,
  disabledReason = null,
  profileGeneration = null,
  runningApplicationId = null,
  profileFreshness,
  profileSuggestions,
  settings,
  onNewApplication,
  onImportApplication,
  importing = false,
  importNotice = null,
  onArchiveApplication,
  onRenameApplication,
  onDeleteApplication,
  busyApplicationId = null,
  applicationNotice = null,
  initialShowArchived = false,
  initialApplicationQuery,
  initialApplicationView,
  folders,
  initialFolderPreferences,
  onOpenApplication,
  onOpenApplications,
  onManageProfile,
  onManageEvidence,
}: HomeViewProps) {
  const profilePresentation =
    profileGeneration === null
      ? profileStatusPresentation(profile)
      : profileGenerationPresentation();
  const evidenceView = evidencePresentation(evidence, legacyEvidenceSourceCount);
  const onHome = section === "home";
  return (
    <div className="app-frame">
      <main className="app-shell app-shell-single">
        <SectionColumn
          section={section}
          title={
            onHome ? (
              workspaceTitle
            ) : (
              <h1>{section === "applications" ? t`Applications` : t`Settings`}</h1>
            )
          }
        >
          {errorMessage === null ? null : (
            <div className="error-banner" role="alert">
              <p>{errorMessage}</p>
            </div>
          )}

          {onHome ? (
            <>
              <FirstRunQuestion />
              <GettingStarted
                inputs={{ evidence, legacyEvidenceSourceCount, profile, applications }}
                actions={{
                  onManageEvidence,
                  onManageProfile,
                  onNewApplication,
                  onOpenApplication,
                  onShowNeedsYou: () => {
                    requestNeedsYou();
                    onOpenApplications();
                  },
                }}
              />

              {/* Evidence first, then the profile built from it: one pipeline, not two choices. */}
              <CareerPanel
                evidence={{
                  id: "home-evidence-title",
                  title: t`Career evidence`,
                  presentation: evidenceView,
                  summary: evidenceView.headline,
                  action: (
                    <button className="link-action" type="button" onClick={onManageEvidence}>
                      {evidenceView.action}
                    </button>
                  ),
                  children: (
                    <>
                      {evidenceView.detail === "" || evidenceView.tone === "ready" ? null : (
                        <p className="career-panel-summary">{evidenceView.detail}</p>
                      )}
                      {evidenceView.empty ? (
                        <HomeConversationStart onOpenEvidence={onManageEvidence} />
                      ) : null}
                      <HostHomeEvidence openEvidence={onManageEvidence} />
                    </>
                  ),
                }}
                profile={{
                  id: "home-profile-title",
                  title: t`Career profile`,
                  presentation: profilePresentation,
                  summary: profilePresentation.description,
                  action: (
                    <button
                      className="link-action"
                      type="button"
                      disabled={profile.kind === "unsupported"}
                      onClick={onManageProfile}
                    >
                      {profilePresentation.action}
                    </button>
                  ),
                  children: (
                    <>
                      {profileSuggestions}
                      {profileGeneration === null ? (
                        profileFreshness
                      ) : (
                        <div role="status">
                          <ProfileGenerationSummary activity={profileGeneration} />
                        </div>
                      )}
                    </>
                  ),
                }}
              />
            </>
          ) : null}

          {section === "settings" ? null : (
            <section className="panel home-applications" aria-labelledby="home-applications-title">
              <div className="home-section-head">
                <h2
                  id="home-applications-title"
                  className={onHome ? undefined : "sr-only"}
                >{t`Applications`}</h2>
                <div className="home-section-actions">
                  {onHome || onImportApplication === undefined ? null : (
                    <button
                      className="button button-outline"
                      type="button"
                      disabled={disabled || importing}
                      aria-describedby="home-import-explanation"
                      onClick={onImportApplication}
                    >
                      {importing ? t`Importing…` : t`Import from another workspace`}
                    </button>
                  )}
                  {onNewApplication === undefined ? null : (
                    <button
                      className={onHome ? "button button-outline" : "button button-primary"}
                      type="button"
                      disabled={disabled}
                      onClick={onNewApplication}
                    >{t`New application`}</button>
                  )}
                </div>
              </div>
              {onHome || onImportApplication === undefined ? null : (
                <p className="home-card-copy" id="home-import-explanation">
                  {applicationImportExplanation()}
                </p>
              )}
              {!disabled || disabledReason === null ? null : (
                <p className="home-card-copy home-actions-blocked" role="status">
                  {disabledReason}
                </p>
              )}
              {[importNotice, applicationNotice].map((notice, index) =>
                notice === null ? null : notice.kind === "error" ? (
                  <div
                    className="error-banner"
                    role="alert"
                    key={index === 0 ? "import" : "action"}
                  >
                    <p>{notice.message}</p>
                  </div>
                ) : (
                  <p
                    className="home-card-copy home-import-success"
                    role="status"
                    key={index === 0 ? "import" : "action"}
                  >
                    {notice.message}
                  </p>
                ),
              )}
              <ApplicationsList
                state={applications}
                now={now}
                onOpen={onOpenApplication}
                onArchive={onArchiveApplication}
                onRename={onRenameApplication}
                onDelete={onDeleteApplication}
                busyApplicationId={busyApplicationId}
                runningApplicationId={runningApplicationId}
                disabled={disabled}
                initialShowArchived={initialShowArchived}
                {...(initialApplicationQuery === undefined
                  ? {}
                  : { initialQuery: initialApplicationQuery })}
                {...(initialApplicationView === undefined
                  ? {}
                  : { initialView: initialApplicationView })}
                folders={folders}
                initialFolderPreferences={initialFolderPreferences}
                onShowAll={onHome ? onOpenApplications : undefined}
              />
            </section>
          )}

          {section !== "settings" || settings === undefined ? null : (
            <section className="panel home-settings" aria-label={t`Settings`}>
              {settings}
            </section>
          )}
        </SectionColumn>
      </main>
    </div>
  );
}

/**
 * The scrolling column of the three pages under its title. Opening another of the three pages starts it at its top and moves focus to its title, so
 * assistive technology says where the person is. The first page shown leaves focus alone.
 */
function SectionColumn({
  section,
  title,
  children,
}: {
  readonly section: HomeSection;
  readonly title: ReactNode;
  readonly children: ReactNode;
}) {
  const column = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const shown = useRef(section);
  useEffect(() => {
    if (shown.current === section) return;
    shown.current = section;
    // Hidden behind another page: that page keeps its own scroll and focus.
    if (column.current === null || column.current.offsetParent === null) return;
    column.current.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [section]);
  return (
    <div ref={column} className={`main-column home-page home-page-${section}`}>
      <header className="home-header">
        <div ref={heading} tabIndex={-1} className="home-page-title">
          {title}
        </div>
      </header>
      {children}
    </div>
  );
}

// -- Container ------------------------------------------------------------------------------

export interface HomeScreenProps {
  readonly workspaceId: string;
  readonly section?: HomeSection;
  readonly workspaceTitle: ReactNode;
  readonly profileCapabilities: HostProfileCapabilities;
  readonly evidenceCapabilities: CareerEvidenceCapabilities;
  /** Bumped when the knowledge selection or contents change, so the summary reads again. */
  readonly evidenceRevision: number;
  /** Bumped when an agent or the service changed the workspace, so the list is read again. */
  readonly activityRevision?: number;
  readonly legacyEvidenceSourceCount: number;
  readonly applicationCapabilities: HostApplicationCapabilities;
  readonly errorMessage: string | null;
  /** Disables the actions that change applications; navigation stays available. */
  readonly disabled: boolean;
  readonly disabledReason?: string | null;
  readonly profileGeneration?: ProfileGenerationActivity | null;
  readonly runningApplicationId?: string | null;
  readonly settings?: ReactNode;
  /** Opens an application the New application form created; the form needs the host's create. */
  readonly onApplicationCreated?: (application: ApplicationSummaryView) => void;
  readonly onOpenApplication: (application: ApplicationSummaryView) => void;
  readonly onOpenApplications: () => void;
  /** Told after a card renamed an application, so the window's pages use the new name. */
  readonly onApplicationRenamed?: (application: ApplicationSummaryView) => void;
  readonly onManageProfile: () => void;
  readonly onManageEvidence: () => void;
}

export function HomeScreen({
  workspaceId,
  section = "home",
  workspaceTitle,
  profileCapabilities,
  evidenceCapabilities,
  evidenceRevision,
  activityRevision = 0,
  legacyEvidenceSourceCount,
  applicationCapabilities,
  errorMessage,
  disabled,
  disabledReason = null,
  profileGeneration = null,
  runningApplicationId = null,
  settings,
  onApplicationCreated,
  onOpenApplication,
  onOpenApplications,
  onApplicationRenamed,
  onManageProfile,
  onManageEvidence,
}: HomeScreenProps) {
  const [profile, setProfile] = useState<HomeProfileStatus>({ kind: "loading" });
  const [reviewedProfileId, setReviewedProfileId] = useState<string | undefined>(undefined);
  const [homeProfileId, setHomeProfileId] = useState<string | undefined>(undefined);
  const [freshness, setFreshness] = useState<ProfileFreshnessResult | undefined>(undefined);
  const [evidence, setEvidence] = useState<CareerEvidenceStatus>({ kind: "loading" });
  const [applications, setApplications] = useState<HomeApplicationsState>({ status: "loading" });
  const profileRef = useRef(profileCapabilities);
  profileRef.current = profileCapabilities;
  const evidenceRef = useRef(evidenceCapabilities);
  evidenceRef.current = evidenceCapabilities;
  const listApplications = applicationCapabilities.listApplications;
  const importApplication = applicationCapabilities.importApplication;
  const archiveApplication = applicationCapabilities.archiveApplication;
  const deleteApplication = applicationCapabilities.deleteApplication;
  const renameApplication = applicationCapabilities.renameApplication;
  const createApplication = applicationCapabilities.createApplication;
  const setApplicationLanguage = applicationCapabilities.setApplicationLanguage;
  const folderCapabilities = applicationCapabilities.applicationFolders;
  const [folders, setFolders] = useState<readonly ApplicationFolderView[] | undefined>(undefined);
  const [creatingApplication, setCreatingApplication] = useState(false);
  const [busyApplicationId, setBusyApplicationId] = useState<string | null>(null);
  const [applicationNotice, setApplicationNotice] = useState<ApplicationActionNotice | null>(null);
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<ApplicationImportNotice | null>(null);
  const [applicationsRevision, setApplicationsRevision] = useState(0);
  const importRun = useRef(0);

  // A different workspace never inherits the previous one's import outcome.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the workspace id is the trigger.
  useEffect(() => {
    importRun.current += 1;
    setImporting(false);
    setImportNotice(null);
    setBusyApplicationId(null);
    setApplicationNotice(null);
  }, [workspaceId]);

  // One action at a time; its outcome replaces the previous notice and re-reads the list.
  const runApplicationAction = (
    application: ApplicationSummaryView,
    action: ApplicationAction,
    operation: () => Promise<unknown>,
  ) => {
    const run = importRun.current;
    setBusyApplicationId(application.id);
    setImportNotice(null);
    setApplicationNotice(null);
    operation()
      .then(() => {
        if (run !== importRun.current) return;
        setApplicationNotice(applicationActionSuccessNotice(application.name, action));
        setApplicationsRevision((revision) => revision + 1);
      })
      .catch((error: unknown) => {
        if (run === importRun.current) {
          setApplicationNotice(applicationActionErrorNotice(error, action));
        }
      })
      .finally(() => {
        if (run === importRun.current) setBusyApplicationId(null);
      });
  };
  const onArchiveApplication =
    archiveApplication === undefined
      ? undefined
      : (application: ApplicationSummaryView, archived: boolean) =>
          runApplicationAction(application, archived ? "archive" : "restore", () =>
            archiveApplication(workspaceId, application.id, archived),
          );
  // The card shows a failed rename in its own field, so it leaves the list's notice alone.
  const onRenameApplication =
    renameApplication === undefined
      ? undefined
      : async (application: ApplicationSummaryView, name: string) => {
          const renamed = await renameApplication(workspaceId, application.id, name);
          setApplications((current) =>
            current.status === "ready"
              ? {
                  status: "ready",
                  applications: current.applications.map((item) =>
                    item.id === renamed.id ? renamed : item,
                  ),
                }
              : current,
          );
          onApplicationRenamed?.(renamed);
        };
  const onDeleteApplication =
    deleteApplication === undefined
      ? undefined
      : (application: ApplicationSummaryView) =>
          runApplicationAction(application, "delete", () =>
            deleteApplication(workspaceId, application.id),
          );

  const runImport =
    importApplication === undefined
      ? undefined
      : () => {
          const run = ++importRun.current;
          setImporting(true);
          setImportNotice(null);
          setApplicationNotice(null);
          importApplication(workspaceId)
            .then((result) => {
              if (run !== importRun.current) return;
              setImportNotice(
                applicationImportSuccessNotice(result.application.name, result.imported),
              );
              setApplicationsRevision((revision) => revision + 1);
            })
            .catch((error: unknown) => {
              if (run === importRun.current) setImportNotice(applicationImportErrorNotice(error));
            })
            .finally(() => {
              if (run === importRun.current) setImporting(false);
            });
        };

  // Read again when a generation ends, so a Home left open shows the profile it saved.
  const generating = profileGeneration !== null;
  useEffect(() => {
    if (generating) return;
    let active = true;
    void readHomeProfile(profileRef.current, workspaceId).then((loaded) => {
      if (!active) return;
      setProfile(loaded.status);
      setReviewedProfileId(loaded.status.kind === "reviewed" ? loaded.profileId : undefined);
      setHomeProfileId(loaded.profileId);
    });
    return () => {
      active = false;
    };
  }, [workspaceId, generating]);

  // Only a reviewed profile can be stale; the other states are known from the status alone. The
  // evidence revision re-reads it after the career evidence changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `evidenceRevision` re-reads freshness after the knowledge changes; the capabilities go through a ref.
  useEffect(() => {
    setFreshness(undefined);
    if (reviewedProfileId === undefined) return;
    let active = true;
    void loadProfileFreshness(profileRef.current, workspaceId, reviewedProfileId).then((read) => {
      if (active) setFreshness(read);
    });
    return () => {
      active = false;
    };
  }, [workspaceId, reviewedProfileId, evidenceRevision]);

  const suggestionCount = usePendingFactSuggestionCount(
    profileRef.current.factSuggestions,
    workspaceId,
    homeProfileId,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `evidenceRevision` re-reads the base after the knowledge changes; the capabilities go through a ref so a new object never refetches.
  useEffect(() => {
    let active = true;
    void loadCareerEvidenceStatus(
      evidenceRef.current,
      workspaceId,
      safeKnowledgeBaseDisplayName,
    ).then((loaded) => {
      if (active) setEvidence(loaded);
    });
    return () => {
      active = false;
    };
  }, [workspaceId, evidenceRevision]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `applicationsRevision` re-reads the list after an import, archive or delete, and `activityRevision` after an agent's or the service's change.
  useEffect(() => {
    if (listApplications === undefined) {
      setApplications({ status: "unavailable" });
      return;
    }
    // A Home returned to keeps showing its list while it is read again.
    let active = true;
    listApplications(workspaceId)
      .then((loaded) => {
        if (active) setApplications({ status: "ready", applications: loaded });
      })
      .catch(() => {
        if (active) setApplications({ status: "unavailable" });
      });
    return () => {
      active = false;
    };
  }, [workspaceId, listApplications, applicationsRevision, activityRevision]);

  // Folders are read with the list, so a move, create or delete shows in both at once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `applicationsRevision` re-reads the folders after any change.
  useEffect(() => {
    if (folderCapabilities === undefined) {
      setFolders(undefined);
      return;
    }
    let active = true;
    folderCapabilities
      .listFolders(workspaceId)
      .then((loaded) => {
        if (active) setFolders(loaded);
      })
      .catch(() => {
        // Without the folder list Home shows the flat list, as on a host without folders.
        if (active) setFolders(undefined);
      });
    return () => {
      active = false;
    };
  }, [workspaceId, folderCapabilities, applicationsRevision]);

  const folderActions: HomeFolderActions | undefined =
    folderCapabilities === undefined || folders === undefined
      ? undefined
      : {
          folders,
          onCreate: async (name) => {
            await folderCapabilities.createFolder(workspaceId, name);
            setApplicationsRevision((revision) => revision + 1);
          },
          onRename: async (folder, name) => {
            await folderCapabilities.renameFolder(workspaceId, folder.id, name);
            setApplicationsRevision((revision) => revision + 1);
          },
          onDelete: async (folder) => {
            await folderCapabilities.deleteFolder(workspaceId, folder.id);
            setApplicationsRevision((revision) => revision + 1);
          },
          onMove: (application, folderId) => {
            const run = importRun.current;
            setBusyApplicationId(application.id);
            setImportNotice(null);
            setApplicationNotice(null);
            folderCapabilities
              .moveApplication(workspaceId, application.id, folderId)
              .then(() => {
                if (run !== importRun.current) return;
                setApplicationNotice({
                  kind: "success",
                  message: folderMoveNotice(application, folderId, folders),
                });
                setApplicationsRevision((revision) => revision + 1);
              })
              .catch((error: unknown) => {
                if (run !== importRun.current) return;
                setApplicationNotice({
                  kind: "error",
                  message: folderErrorMessage(
                    error,
                    t`The application could not be moved. Try again.`,
                  ),
                });
              })
              .finally(() => {
                if (run === importRun.current) setBusyApplicationId(null);
              });
          },
        };

  const freshnessLine = profileFreshnessPresentation(profile, freshness);
  const canCreate = createApplication !== undefined && onApplicationCreated !== undefined;
  const homeView = (
    <HomeView
      section={section}
      workspaceTitle={workspaceTitle}
      profile={profile}
      evidence={evidence}
      legacyEvidenceSourceCount={legacyEvidenceSourceCount}
      applications={applications}
      now={new Date()}
      errorMessage={errorMessage}
      disabled={disabled}
      disabledReason={disabledReason}
      profileGeneration={profileGeneration}
      runningApplicationId={runningApplicationId}
      {...(freshnessLine === undefined
        ? {}
        : {
            profileFreshness: (
              <ProfileFreshnessNote presentation={freshnessLine} onAction={onManageProfile} />
            ),
          })}
      {...(suggestionCount === 0
        ? {}
        : {
            profileSuggestions: (
              <ProfileSuggestionsNote count={suggestionCount} onAction={onManageProfile} />
            ),
          })}
      {...(settings === undefined ? {} : { settings })}
      {...(canCreate ? { onNewApplication: () => setCreatingApplication(true) } : {})}
      {...(runImport === undefined ? {} : { onImportApplication: runImport })}
      importing={importing}
      importNotice={importNotice}
      {...(onArchiveApplication === undefined ? {} : { onArchiveApplication })}
      {...(onRenameApplication === undefined ? {} : { onRenameApplication })}
      {...(onDeleteApplication === undefined ? {} : { onDeleteApplication })}
      busyApplicationId={busyApplicationId}
      applicationNotice={applicationNotice}
      {...(folderActions === undefined ? {} : { folders: folderActions })}
      onOpenApplication={onOpenApplication}
      onOpenApplications={onOpenApplications}
      onManageProfile={onManageProfile}
      onManageEvidence={onManageEvidence}
    />
  );
  if (!creatingApplication || !canCreate) return homeView;
  return (
    <>
      {homeView}
      <NewApplicationDialog
        createApplication={async (name, job, folderId, language) => {
          let created = await createApplication(workspaceId, name, job);
          // The application exists either way; a failed language change leaves the workspace's.
          if (language !== undefined && setApplicationLanguage !== undefined) {
            created = await setApplicationLanguage(workspaceId, created.id, language).catch(
              () => created,
            );
          }
          if (folderId === undefined || folderCapabilities === undefined) return created;
          // A failed move leaves it in no folder.
          return folderCapabilities
            .moveApplication(workspaceId, created.id, folderId)
            .catch(() => created);
        }}
        languageChoice={setApplicationLanguage !== undefined}
        jobPagesAllowed={applicationCapabilities.jobPagesAllowed !== false}
        {...(folders === undefined ? {} : { folders })}
        onCreated={(application) => {
          // Home lists the new application when the person comes back to it.
          setApplicationsRevision((revision) => revision + 1);
          onApplicationCreated(application);
        }}
        onClose={() => setCreatingApplication(false)}
      />
    </>
  );
}
