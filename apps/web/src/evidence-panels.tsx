import { type ApiClient, type ApiSchemas, describeError } from "@draft-loop/client-core/api-client";
import { knowledgeBaseDisplayName } from "@draft-loop/ui/career-evidence";
import { countedNouns } from "@draft-loop/ui/counted-nouns";
import { PageSection } from "@draft-loop/ui/page-sections";
import { useShortList } from "@draft-loop/ui/short-list";
import { t } from "@lingui/core/macro";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { CareerInterviewSection } from "./career-interview.js";
import { CertificationsSection } from "./certifications.js";
import { ConsentStep } from "./consent.js";
import {
  downloadOffered,
  downloadSourceFile,
  fileAddedLine,
  filesInOrder,
  isInterviewSource,
  isPastedSource,
} from "./evidence-file-model.js";
import { useRecordId } from "./record-context.js";
import { RepositoryFactsSection } from "./repository-facts.js";
import { saveFile } from "./save-file.js";
import { ScreeningNote, useScreening } from "./screening.js";
import { useCanRelease } from "./screening-access.js";
import { sourceStatus } from "./screening-model.js";
import { activeBases, formatBytes } from "./sources-model.js";
import { WorkJournalSection } from "./work-journal.js";

type KnowledgeBase = ApiSchemas["KnowledgeBase"];
type KnowledgeSource = ApiSchemas["KnowledgeSource"];

export interface StoragePermissionPanelProps {
  readonly client: ApiClient;
  /** The record's workspace, which names the model providers; the default pair until read. */
  readonly workspace: ApiSchemas["Workspace"] | undefined;
  /** Says whether the permission is recorded, once it is read and on each change. */
  readonly onDone?: ((done: boolean) => void) | undefined;
}

/**
 * The permission to store the candidate's material, asked above the Career evidence page's card in
 * sign-in mode, where the server refuses uploads without it. Once recorded it reads as one line,
 * which the page shows below the documents.
 */
export function StoragePermissionPanel({ client, workspace, onDone }: StoragePermissionPanelProps) {
  return (
    <section className="panel host-panel storage-permission">
      <ConsentStep
        client={client}
        kind="material-storage"
        workspace={workspace}
        compact
        onGranted={onDone}
      />
    </section>
  );
}

/** A selected knowledge base with its files. */
export interface FileGroup {
  readonly base: KnowledgeBase;
  readonly sources: readonly KnowledgeSource[];
}

export interface FileChecksPanelProps {
  /** The selected knowledge bases, or undefined until they are read. */
  readonly groups: readonly FileGroup[] | undefined;
  /** Why the files could not be read, if they could not. */
  readonly problem?: string | undefined;
  /** Why the screening status could not be read, shown once above the files. */
  readonly screeningProblem?: string | undefined;
  /** What to show beside a file, such as its injection screening status. */
  readonly details: (source: KnowledgeSource) => ReactNode;
  /** Whether a file waits for someone, such as a quarantined one; those come first. */
  readonly needsCare?: ((source: KnowledgeSource) => boolean) | undefined;
  /** What the person can do with a file, such as download it. */
  readonly actions?: ((source: KnowledgeSource) => ReactNode) | undefined;
  /** What to show under a file, such as the versions it replaced. */
  readonly below?: ((source: KnowledgeSource) => ReactNode) | undefined;
}

/** One knowledge base's files, newest first; the first ones until the person asks for all. */
function FileGroupList({
  base,
  sources,
  only,
  needsCare,
  details,
  actions,
  below,
}: Pick<FileChecksPanelProps, "needsCare" | "details" | "actions" | "below"> &
  FileGroup & {
    /** The only base shown, which needs no name of its own. */
    readonly only: boolean;
  }) {
  const { shown, toggle } = useShortList(filesInOrder(sources, needsCare));
  return (
    <div>
      {/* One base needs no name of its own: the heading above says whose files these are. */}
      <h3 id={`file-group-${base.id}`} className={only ? "sr-only" : undefined}>
        {knowledgeBaseDisplayName(base.displayName)}
        <span className="evidence-file-count">
          {" · "}
          {countedNouns.file(sources.length)}
        </span>
      </h3>
      {/* A long list scrolls inside its own box so the sections below stay near (#2635). */}
      <ul
        className="sources evidence-files"
        aria-labelledby={`file-group-${base.id}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll region needs focus to scroll by keyboard.
        tabIndex={0}
      >
        {shown.map((source) => {
          const added = fileAddedLine(source);
          return (
            <li key={source.id}>
              <div className="evidence-file-name">
                <span>{source.displayName}</span>
                {isInterviewSource(source) ? (
                  <span className="evidence-file-tag">{t`From career interview`}</span>
                ) : isPastedSource(source) ? (
                  <span className="evidence-file-tag">{t`Pasted text`}</span>
                ) : null}
              </div>
              <div className="evidence-file-checks">
                {details(source)} {actions?.(source)}
              </div>
              <div className="muted evidence-file-meta">
                {added === undefined ? null : `${added} · `}
                {formatBytes(source.sizeBytes)}
              </div>
              {below?.(source)}
            </li>
          );
        })}
      </ul>
      {toggle}
    </div>
  );
}

/** The files in the selected knowledge bases, each with when it was added and its screening status. */
export function FileChecksPanel({
  groups,
  problem,
  screeningProblem,
  needsCare,
  details,
  actions,
  below,
}: FileChecksPanelProps) {
  const files = groups?.flatMap((group) => group.sources) ?? [];
  return (
    <PageSection
      id="evidence-documents"
      title={t`Your documents`}
      count={files.length}
      className="evidence-documents"
    >
      <p className="muted">{t`Each file is checked for hidden instructions before runs use it. Quarantined files wait until an owner or admin releases them.`}</p>
      {problem === undefined ? null : (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {screeningProblem === undefined ? null : <p className="muted">{screeningProblem}</p>}
      {groups === undefined ? (
        problem === undefined ? (
          <p role="status">{t`Reading your files…`}</p>
        ) : null
      ) : files.length === 0 ? (
        <p className="muted">{t`No files in the selected knowledge bases yet.`}</p>
      ) : (
        groups.map(({ base, sources }) =>
          sources.length === 0 ? null : (
            <FileGroupList
              key={base.id}
              base={base}
              sources={sources}
              only={groups.length === 1}
              needsCare={needsCare}
              details={details}
              actions={actions}
              below={below}
            />
          ),
        )
      )}
    </PageSection>
  );
}

export interface SelectedBases {
  /** The selected knowledge bases with their files; undefined until read. */
  readonly groups: readonly FileGroup[] | undefined;
  /** Why they could not be read, if they could not. */
  readonly problem: string | undefined;
}

/**
 * Reads the record's selected knowledge bases and their files, and again each time `revision`
 * changes, since the shared page saves the selection and adds files.
 */
export function useSelectedBases(client: ApiClient, revision: number): SelectedBases {
  const workspaceId = useRecordId();
  const [groups, setGroups] = useState<readonly FileGroup[] | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` re-reads the files after the shared page changes the selection or adds files.
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const [workspace, { knowledgeBases }] = await Promise.all([
          client.call("GET /v1/workspaces/{workspaceId}", { path: { workspaceId } }),
          client.call("GET /v1/knowledge-bases", { query: { workspaceId } }),
        ]);
        const selected = activeBases(knowledgeBases).filter((base) =>
          workspace.knowledgeBaseIds.includes(base.id),
        );
        const next = await Promise.all(
          selected.map(async (base) => ({
            base,
            sources: (
              await client.call("GET /v1/knowledge-bases/{knowledgeBaseId}/sources", {
                path: { knowledgeBaseId: base.id },
              })
            ).sources,
          })),
        );
        if (!current) return;
        setGroups(next);
        setProblem(undefined);
      } catch (error) {
        if (current) setProblem(describeError(error));
      }
    })();
    return () => {
      current = false;
    };
  }, [client, workspaceId, revision]);

  return { groups, problem };
}

export interface EvidenceFileChecksProps extends SelectedBases {
  readonly client: ApiClient;
  /** Changes when the shared page changes the knowledge selection or adds files. */
  readonly revision: number;
}

/** The selected bases' files with their screening chips; the statuses are read again per revision. */
export function EvidenceFileChecks({ client, revision, groups, problem }: EvidenceFileChecksProps) {
  const screening = useScreening(client);
  const reloadScreening = screening.reload;

  // The screening statuses are read once on mount; a later revision reads them again.
  const firstRevision = useRef(revision);
  useEffect(() => {
    if (firstRevision.current !== revision) void reloadScreening();
  }, [revision, reloadScreening]);

  const details = useCallback(
    (source: KnowledgeSource) =>
      screening.statuses === undefined ? null : (
        <ScreeningNote
          client={client}
          status={sourceStatus(screening.statuses, source)}
          subject={source.displayName}
          onReleased={() => void reloadScreening()}
        />
      ),
    [client, screening.statuses, reloadScreening],
  );

  const canRelease = useCanRelease();
  const actions = useCallback(
    (source: KnowledgeSource) => {
      // Until the statuses are read, a quarantined file is not known; offer nothing yet.
      if (screening.statuses === undefined && !canRelease) return null;
      const status =
        screening.statuses === undefined ? undefined : sourceStatus(screening.statuses, source);
      return downloadOffered(status, canRelease) ? (
        <DownloadFileButton client={client} source={source} />
      ) : (
        <span className="muted">{t`Ask an owner or admin to release this file before downloading it.`}</span>
      );
    },
    [client, screening.statuses, canRelease],
  );

  return (
    <FileChecksPanel
      groups={groups}
      problem={problem}
      screeningProblem={screening.problem}
      needsCare={(source) =>
        screening.statuses !== undefined &&
        sourceStatus(screening.statuses, source)?.quarantined === true
      }
      details={details}
      actions={actions}
      below={(source) => <EarlierVersions client={client} source={source} />}
    />
  );
}

/** The versions a newer file of the same name replaced, folded: runs no longer read them. */
export function EarlierVersions({
  client,
  source,
}: {
  readonly client: ApiClient;
  readonly source: KnowledgeSource;
}) {
  const versions = source.previousVersions ?? [];
  if (versions.length === 0) return null;
  return (
    <details className="evidence-file-versions">
      <summary>
        {t`Earlier versions (${versions.length})`}{" "}
        <span className="sr-only">{source.displayName}</span>
      </summary>
      <p className="muted">{t`New CVs use only the latest version. To go back, download an earlier version and add it again.`}</p>
      <ul>
        {versions.map((version) => (
          <li key={version.versionId}>
            <span className="muted">
              {fileAddedLine({ ...source, createdAt: version.createdAt })} ·{" "}
              {formatBytes(version.sizeBytes)}
            </span>{" "}
            <DownloadFileButton client={client} source={source} versionId={version.versionId} />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Saves the file's stored bytes under its own name; a refusal shows beside the button. */
function DownloadFileButton({
  client,
  source,
  versionId,
}: {
  readonly client: ApiClient;
  readonly source: KnowledgeSource;
  /** An earlier version; the latest without it. */
  readonly versionId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  return (
    <>
      <button
        type="button"
        className="button button-outline"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setProblem(undefined);
          void downloadSourceFile(client, source, versionId)
            .then((bytes) => saveFile(bytes, source.displayName))
            .catch((error: unknown) => setProblem(describeError(error)))
            .finally(() => setBusy(false));
        }}
      >
        {t`Download`} <span className="sr-only">{source.displayName}</span>
      </button>
      {problem === undefined ? null : (
        <span className="problem" role="alert">
          {problem}
        </span>
      )}
    </>
  );
}

/**
 * The panels below the knowledge panel over one reading: file checks, the code repositories Redakloop reads, the imported certifications, then the optional ones, most
 * used first: the career interview, then the work journal where the server serves it. Private
 * sections sit in the card's Advanced options (`evidence-advanced.tsx`).
 */
export function EvidenceSections({
  client,
  revision,
  workJournal,
  liveVoice,
  openSettings,
  openProfile,
  onChanged,
}: EvidenceSectionsProps) {
  const { groups, problem } = useSelectedBases(client, revision);
  const bases = groups?.map((group) => group.base);
  return (
    <>
      <EvidenceFileChecks client={client} revision={revision} groups={groups} problem={problem} />
      <RepositoryFactsSection
        client={client}
        revision={revision}
        openProfile={openProfile}
        onChanged={onChanged}
      />
      <CertificationsSection client={client} revision={revision} onChanged={onChanged} />
      <div className="evidence-optional">
        <h2>{t`More ways to add evidence`}</h2>
        <p>{t`Optional. You can use these at any time.`}</p>
      </div>
      <CareerInterviewSection
        client={client}
        bases={bases}
        onChanged={onChanged}
        liveVoice={liveVoice === true}
      />
      {workJournal === true ? (
        <WorkJournalSection
          client={client}
          bases={bases}
          openSettings={openSettings}
          onChanged={onChanged}
        />
      ) : null}
    </>
  );
}

export interface EvidenceSectionsProps {
  readonly client: ApiClient;
  readonly revision: number;
  /** Shows the work journal review, in both modes since #2783. */
  readonly workJournal?: boolean;
  /**
   * Shows the interview's live voice; the web shows it only with the owner token for now. The
   * written career interview shows in every mode (#2735).
   */
  readonly liveVoice?: boolean;
  /** Opens Home, for the Work journal's link to Agents. */
  readonly openSettings?: (() => void) | undefined;
  /** Opens the Career profile page, for the facts the code repositories added. */
  readonly openProfile?: (() => void) | undefined;
  /** Tells the shared page a panel added evidence, so it reads the record again. */
  readonly onChanged?: (() => void) | undefined;
}
