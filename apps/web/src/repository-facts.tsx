import type { ApiClient, ApiInput } from "@draft-loop/client-core/api-client";
import { countedNouns } from "@draft-loop/ui/counted-nouns";
import { formatDate, formatDateTime, formatList } from "@draft-loop/ui/locale-format";
import { PageSection } from "@draft-loop/ui/page-sections";
import { useShortList } from "@draft-loop/ui/short-list";
import { t } from "@lingui/core/macro";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { PreviewTag } from "./preview-tag.js";
import { useRecordId } from "./record-context.js";
import {
  type CareerRepositories,
  type CareerRepository,
  factsChanged,
  groupedFacts,
  newWorkText,
  type ReadStanding,
  readCannotHelp,
  readDetailText,
  readStandings,
  readsDoneText,
  readsLeftText,
  readsWaiting,
  repositoriesToRead,
  repositoryFactsOff,
  repositoryFactsProblem,
  repositoryLabel,
  repositoryStatusText,
  splitRepositories,
  unfinishedFirst,
  upToDate,
} from "./repository-facts-model.js";
import { SettingSwitch } from "./setting-switch.js";

const route = "/v1/workspaces/{workspaceId}/career-repositories";
/** How often the page looks again while a repository is being read. */
const lookAgainMs = 5_000;

export type RepositoryChange = ApiInput<`PUT ${typeof route}`>["body"];

export interface RepositoryFactsPanelProps {
  readonly view: CareerRepositories;
  readonly busy: boolean;
  readonly problem?: string | undefined;
  readonly onChange: (change: RepositoryChange) => Promise<boolean>;
  readonly onSearch: () => void;
  /** Asks for a read of each named repository, one after the other. */
  readonly onRead: (names: readonly string[]) => void;
  readonly onRemoveFacts: (name: string) => void;
  /** Opens the Career profile page, where the facts are. */
  readonly onOpenProfile?: (() => void) | undefined;
}

function RepositoryRow({
  entry,
  standing,
  panel,
}: {
  readonly entry: CareerRepository;
  readonly standing: ReadStanding | undefined;
  readonly panel: RepositoryFactsPanelProps;
}) {
  const id = useId();
  const [removing, setRemoving] = useState(false);
  const { view, busy, onChange, onRead, onRemoveFacts } = panel;
  const { name, facts, lastRead } = entry;
  const waiting = standing !== undefined && standing.kind !== "stuck";
  const reading = standing?.kind === "reading";
  const label = repositoryLabel(entry, standing);
  const detail = readDetailText(entry);
  const newWork = newWorkText(entry, view, (at) => formatDate(at) ?? at);
  const disagreements = lastRead?.disagreements ?? [];
  const count = countedNouns.fact(facts.length);
  return (
    <li className="repository-row">
      <div className="repository-row-head">
        <div>
          <a id={`${id}-name`} href={`https://github.com/${name}`} target="_blank" rel="noreferrer">
            {name}
          </a>
          <span className={`status-badge repository-label-${label.kind}`}>{label.text}</span>
          {entry.fork === true ? <span className="evidence-file-tag">{t`Fork`}</span> : null}
          {entry.yours ? null : (
            <span className="evidence-file-tag">{t`Someone else's: only your part is kept`}</span>
          )}
          <p id={`${id}-status`} className={reading ? "repository-reading" : "muted"}>
            {reading ? <span className="profile-generation-spinner" aria-hidden="true" /> : null}
            {repositoryStatusText(entry, view.enabled, (at) => formatDateTime(at) ?? at, standing)}
          </p>
          {newWork === undefined ? null : <p>{newWork}</p>}
          {entry.betterReading && view.enabled && entry.enabled && !waiting && facts.length > 0 ? (
            <p>{t`Redakloop now picks better facts. Read it again to replace these.`}</p>
          ) : null}
        </div>
        <SettingSwitch
          labelledBy={`${id}-name`}
          describedBy={`${id}-status`}
          on={entry.enabled}
          disabled={busy}
          onChange={(enabled) => void onChange({ kind: "repository", name, enabled })}
        />
      </div>
      {disagreements.length === 0 ? null : (
        <div className="repository-disagreements">
          <strong>{t`Different from your profile. Nothing was changed.`}</strong>
          <ul>
            {disagreements.map(({ found, profile }) => (
              <li key={found}>
                {t`The repository says: ${found}`}
                <br />
                {t`Your profile says: ${profile}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {facts.length === 0 ? null : (
        <details>
          <summary>{t`Show the ${count} from this repository`}</summary>
          {groupedFacts(facts).map((group) => (
            <div key={group.title} className="repository-fact-group">
              <strong>{group.title}</strong>
              <ul>
                {group.facts.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            </div>
          ))}
          {detail === undefined ? null : <p className="muted">{detail}</p>}
        </details>
      )}
      {removing ? (
        <div className="repository-confirm">
          <p>{t`Take the ${count} out of your profile? Redakloop will not add them again.`}</p>
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => {
              setRemoving(false);
              onRemoveFacts(name);
            }}
          >
            {t`Take them out`}
          </button>
          <button
            type="button"
            className="button button-outline"
            onClick={() => setRemoving(false)}
          >
            {t`Keep them`}
          </button>
        </div>
      ) : (
        <div className="repository-actions">
          {view.enabled && entry.enabled && !waiting && !readCannotHelp(entry) ? (
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={() => onRead([name])}
            >
              {upToDate(entry) ? t`Check for new work` : t`Read now`}{" "}
              <span className="sr-only">{name}</span>
            </button>
          ) : null}
          {facts.length === 0 ? null : (
            <button
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              {t`Remove its facts`} <span className="sr-only">{name}</span>
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** The repositories one under the other, the first ones until the person asks for all. */
function RepositoryRows({
  entries,
  standings,
  panel,
}: {
  readonly entries: readonly CareerRepository[];
  readonly standings: ReadonlyMap<string, ReadStanding>;
  readonly panel: RepositoryFactsPanelProps;
}) {
  const { shown, toggle } = useShortList(entries);
  return (
    <>
      <ul className="repository-list">
        {shown.map((entry) => (
          <RepositoryRow
            key={entry.name}
            entry={entry}
            standing={standings.get(entry.name)}
            panel={panel}
          />
        ))}
      </ul>
      {toggle}
    </>
  );
}

/** The main switch, each repository with what its reads added, and ways to find more. */
export function RepositoryFactsPanel(props: RepositoryFactsPanelProps) {
  const { view, busy, problem, onChange, onSearch, onOpenProfile } = props;
  const id = useId();
  const [address, setAddress] = useState("");
  const { shown, others } = splitRepositories(view.repositories);
  const standings = readStandings(view);
  const left = readsLeftText(standings);
  const toRead = repositoriesToRead(view, standings);
  const done = toRead.length === 0 ? readsDoneText(view, standings) : undefined;
  const toReadNames = formatList(toRead.map((name) => name.split("/")[1] ?? name));
  const rows = (entries: readonly CareerRepository[]): ReactNode => (
    <RepositoryRows entries={entries} standings={standings} panel={props} />
  );
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (address.trim() === "") return;
    if (await onChange({ kind: "add", address: address.trim() })) setAddress("");
  };
  return (
    <PageSection
      id="evidence-repositories"
      title={t`Code repositories`}
      count={shown.length}
      className="repository-facts"
    >
      <PreviewTag preview={view.preview} />
      <div className="repository-main">
        <div>
          <strong id={`${id}-main`}>{t`Read my public GitHub repositories`}</strong>
          <p id={`${id}-effect`}>
            {t`Redakloop reads the repositories turned on below and adds the career facts it finds to your profile, each with its source. You can take them out again.`}
            {view.watched
              ? ` ${t`It checks them for new work once a day and reads what is new at most once a week.`}`
              : null}
          </p>
        </div>
        <SettingSwitch
          labelledBy={`${id}-main`}
          describedBy={`${id}-effect`}
          on={view.enabled}
          disabled={busy}
          onChange={(enabled) => void onChange({ kind: "switch", enabled })}
        />
      </div>
      <p className="muted">
        {t`It reads the documentation, releases and merged pull requests, never your source code, and sends them to OpenAI to find the facts.`}
      </p>
      {problem === undefined ? null : (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {toRead.length < 2 ? null : view.monthLimitReached ? (
        <p>{t`This month's reading limit is reached. It starts again next month`}</p>
      ) : (
        <div className="repository-read-all">
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            aria-describedby={`${id}-to-read`}
            onClick={() => props.onRead(toRead)}
          >
            {t`Read all ${toRead.length} that need it`}
          </button>
          <p id={`${id}-to-read`} className="muted">
            {t`One after the other: ${toReadNames}.`}
          </p>
        </div>
      )}
      <div aria-live="polite">
        {left === undefined ? null : <p>{left}</p>}
        {done === undefined ? null : (
          <p>
            {done}{" "}
            {onOpenProfile === undefined ? null : (
              <button type="button" className="link-action" onClick={onOpenProfile}>
                {t`See them in your career profile`}
              </button>
            )}
          </p>
        )}
        {shown.length === 0 ? (
          <p>{t`No repository is on yet. Your documents name none under your own GitHub account.`}</p>
        ) : (
          rows(unfinishedFirst(shown, standings))
        )}
      </div>
      <details className="repository-more">
        <summary>
          {others.length === 0
            ? t`Add another repository`
            : t`Add another repository, or turn on one of ${others.length} more`}
        </summary>
        {others.length === 0 ? null : rows(others)}
        <form className="repository-add" onSubmit={(event) => void add(event)}>
          <label htmlFor={`${id}-address`}>{t`Repository address`}</label>
          <input
            id={`${id}-address`}
            type="text"
            inputMode="url"
            autoComplete="off"
            placeholder={t`github.com/owner/name`}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <button type="submit" className="button button-outline" disabled={busy}>
            {t`Add and turn on`}
          </button>
        </form>
        {view.logins.length === 0 ? (
          <p className="muted">{t`To list your repositories, add your GitHub profile address to your career profile's contact details.`}</p>
        ) : (
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={onSearch}
          >
            {t`Find my repositories on GitHub`}
          </button>
        )}
      </details>
    </PageSection>
  );
}

export interface RepositoryFactsSectionProps {
  readonly client: ApiClient;
  /** Changes when the page's evidence changes, which may name other repositories. */
  readonly revision: number;
  /** Tells the page that a read or a removal changed the profile. */
  readonly openProfile?: (() => void) | undefined;
  readonly onChanged?: (() => void) | undefined;
}

/** Reads and changes the person's repositories; nothing on a server without the feature. */
export function RepositoryFactsSection({
  client,
  revision,
  openProfile,
  onChanged,
}: RepositoryFactsSectionProps) {
  const workspaceId = useRecordId();
  const [view, setView] = useState<CareerRepositories | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [looks, setLooks] = useState(0);
  const latest = useRef<CareerRepositories | undefined>(undefined);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const take = useCallback((next: CareerRepositories) => {
    const before = latest.current;
    latest.current = next;
    setView(next);
    if (before !== undefined && factsChanged(before, next)) changed.current?.();
  }, []);

  const load = useCallback(async () => {
    try {
      take(await client.call(`GET ${route}`, { path: { workspaceId } }));
    } catch (error) {
      // A list already on screen stays, and a waiting read is looked for again.
      if (latest.current === undefined && !repositoryFactsOff(error)) {
        setProblem(repositoryFactsProblem(error));
      }
    }
    setLooks((count) => count + 1);
  }, [client, workspaceId, take]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` reads the list again after the page's evidence changed.
  useEffect(() => {
    void load();
  }, [load, revision]);

  // Asked again after each answer while a read waits, and never otherwise.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `looks` starts the next wait after an answer that failed.
  useEffect(() => {
    if (view === undefined || busy || !readsWaiting(view)) return;
    const timer = setTimeout(() => void load(), lookAgainMs);
    return () => clearTimeout(timer);
  }, [view, busy, load, looks]);

  const act = async (call: () => Promise<CareerRepositories>): Promise<boolean> => {
    setBusy(true);
    setProblem(undefined);
    try {
      take(await call());
      return true;
    } catch (error) {
      setProblem(repositoryFactsProblem(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const path = { workspaceId };

  if (view === undefined) {
    return problem === undefined ? null : (
      <p className="problem" role="alert">
        {t`Your code repositories could not be read. ${problem}`}
      </p>
    );
  }
  return (
    <RepositoryFactsPanel
      view={view}
      busy={busy}
      problem={problem}
      onOpenProfile={openProfile}
      onChange={(body) => act(() => client.call(`PUT ${route}`, { path, body }))}
      onSearch={() => void act(() => client.call(`POST ${route}/search`, { path }))}
      onRead={(names) =>
        void act(() => client.call(`POST ${route}/reads`, { path, body: { names: [...names] } }))
      }
      onRemoveFacts={(name) =>
        void act(() => client.call(`POST ${route}/facts-removal`, { path, body: { name } }))
      }
    />
  );
}
