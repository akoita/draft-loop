import type { ApiClient, ApiInput } from "@draft-loop/client-core/api-client";
import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  addCounts,
  type CareerCertification,
  type CareerCertifications,
  certificationDetails,
  certificationFileTypes,
  certificationStanding,
  certificationsChanged,
  certificationsOff,
  certificationsProblem,
  importText,
  noCounts,
} from "./certifications-model.js";
import { useRecordId } from "./record-context.js";
import { SettingSwitch } from "./setting-switch.js";

const route = "/v1/workspaces/{workspaceId}/career-certifications";

export interface CertificationsPanelProps {
  readonly view: CareerCertifications;
  readonly busy: boolean;
  /** What the last import did. */
  readonly result?: string | undefined;
  readonly problems: readonly string[];
  readonly onImport: (files: readonly File[]) => void;
  readonly onInclude: (id: string, included: boolean) => void;
  readonly onKeepExpired: (id: string, keep: boolean) => void;
}

function CertificationRow({
  entry,
  busy,
  onInclude,
  onKeepExpired,
}: {
  readonly entry: CareerCertification;
  readonly busy: boolean;
  readonly onInclude: CertificationsPanelProps["onInclude"];
  readonly onKeepExpired: CertificationsPanelProps["onKeepExpired"];
}) {
  const id = useId();
  const standing = certificationStanding(entry);
  const details = certificationDetails(entry);
  return (
    <li className="repository-row">
      <div className="repository-row-head">
        <div>
          {entry.url === undefined ? (
            <strong id={`${id}-name`}>{entry.name}</strong>
          ) : (
            <a id={`${id}-name`} href={entry.url} target="_blank" rel="noreferrer">
              {entry.name}
            </a>
          )}{" "}
          {entry.kind === "course" ? <span className="evidence-file-tag">{t`Course`}</span> : null}{" "}
          {entry.expired ? <span className="evidence-file-tag">{t`Expired`}</span> : null}
          <div id={`${id}-about`}>
            {details === "" ? null : <p className="muted">{details}</p>}
            {standing === undefined ? null : <p>{standing}</p>}
          </div>
        </div>
        {/* Nothing was added for a listed one, so there is nothing to take out. */}
        {entry.held === "listed" ? null : (
          <SettingSwitch
            labelledBy={`${id}-name`}
            describedBy={`${id}-about`}
            on={entry.inProfile}
            disabled={busy}
            onChange={(included) => onInclude(entry.id, included)}
          />
        )}
      </div>
      {entry.expired ? (
        <div className="repository-row-head">
          <div>
            <span id={`${id}-keep`}>{t`Keep it in new CVs`}</span>
            <p id={`${id}-keep-effect`} className="muted">
              {entry.keepExpired
                ? t`New CVs may name it and say when it expired.`
                : t`New CVs leave it out, because it has expired.`}
            </p>
          </div>
          <SettingSwitch
            labelledBy={`${id}-keep ${id}-name`}
            describedBy={`${id}-keep-effect`}
            on={entry.keepExpired}
            disabled={busy}
            onChange={(keep) => onKeepExpired(entry.id, keep)}
          />
        </div>
      ) : null}
    </li>
  );
}

/** Takes badge files and a LinkedIn list, and shows each certification they gave. */
export function CertificationsPanel({
  view,
  busy,
  result,
  problems,
  onImport,
  onInclude,
  onKeepExpired,
}: CertificationsPanelProps) {
  const id = useId();
  const { certifications } = view;
  return (
    <section className="panel host-panel repository-facts" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>{t`Certifications`}</h2>
      <p>
        {t`Add your badge files, or the certifications list from your LinkedIn data. Redakloop adds each certification to your profile with its dates and source.`}
      </p>
      <div className="certification-import">
        <label htmlFor={`${id}-files`}>{t`Badge files or LinkedIn list`}</label>
        <input
          id={`${id}-files`}
          type="file"
          multiple
          accept={certificationFileTypes}
          disabled={busy}
          aria-describedby={`${id}-help`}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            // Cleared, so choosing the same file again imports it again.
            event.target.value = "";
            if (files.length > 0) onImport(files);
          }}
        />
        <p id={`${id}-help`} className="muted">
          {t`A badge downloaded as JSON or PNG, or Certifications.csv from LinkedIn. The files are read without AI, and the issuer is not asked to confirm them.`}
        </p>
      </div>
      <details>
        <summary>{t`How to get your LinkedIn list`}</summary>
        <p>
          {t`On LinkedIn, open Settings, then Data privacy, then Get a copy of your data. When your archive is ready, download the ZIP, open it and choose Certifications.csv here.`}
        </p>
      </details>
      <div aria-live="polite" className="certification-result">
        {busy ? <p>{t`Working…`}</p> : null}
        {result === undefined || busy ? null : <p>{result}</p>}
      </div>
      {problems.length === 0 ? null : (
        <div className="problem certification-result" role="alert">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
      {certifications.length === 0 ? null : (
        <ul className="repository-list">
          {certifications.map((entry) => (
            <CertificationRow
              key={entry.id}
              entry={entry}
              busy={busy}
              onInclude={onInclude}
              onKeepExpired={onKeepExpired}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export interface CertificationsSectionProps {
  readonly client: ApiClient;
  /** Changes when the page's evidence changes, which may change what the profile holds. */
  readonly revision: number;
  /** Tells the page that an import or a removal changed the profile. */
  readonly onChanged?: (() => void) | undefined;
}

/** Imports and lists certifications; nothing on a server without the feature. */
export function CertificationsSection({ client, revision, onChanged }: CertificationsSectionProps) {
  const workspaceId = useRecordId();
  const [view, setView] = useState<CareerCertifications | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | undefined>(undefined);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const latest = useRef<CareerCertifications | undefined>(undefined);

  const take = useCallback((next: CareerCertifications) => {
    latest.current = next;
    setView(next);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` reads the list again after the page's evidence changed.
  useEffect(() => {
    let current = true;
    client
      .call(`GET ${route}`, { path: { workspaceId } })
      .then((next) => {
        if (current) take(next);
      })
      .catch((error: unknown) => {
        // A list already on screen stays.
        if (current && latest.current === undefined && !certificationsOff(error)) {
          setProblems([certificationsProblem(error)]);
        }
      });
    return () => {
      current = false;
    };
  }, [client, workspaceId, revision, take]);

  const act = async (work: () => Promise<void>) => {
    const before = latest.current;
    setBusy(true);
    setResult(undefined);
    setProblems([]);
    await work();
    setBusy(false);
    const after = latest.current;
    if (before !== undefined && after !== undefined && certificationsChanged(before, after)) {
      onChanged?.();
    }
  };

  /** One file after the other: each import saves its own profile version. */
  const importFiles = (files: readonly File[]) =>
    act(async () => {
      let counts = noCounts;
      let read = 0;
      const refused: string[] = [];
      for (const file of files) {
        try {
          const { imported, certifications } = await client.call(`POST ${route}`, {
            path: { workspaceId },
            body: file,
            contentType: "application/octet-stream",
          });
          counts = addCounts(counts, imported);
          read += 1;
          take({ certifications });
        } catch (error) {
          refused.push(`${file.name}: ${certificationsProblem(error)}`);
        }
      }
      if (read > 0) setResult(importText(counts));
      setProblems(refused);
    });

  const change = (body: ApiInput<`PUT ${typeof route}`>["body"]) =>
    act(async () => {
      try {
        take(await client.call(`PUT ${route}`, { path: { workspaceId }, body }));
      } catch (error) {
        setProblems([certificationsProblem(error)]);
      }
    });

  if (view === undefined) {
    const problem = problems[0];
    return problem === undefined ? null : (
      <p className="problem" role="alert">
        {t`Your certifications could not be read. ${problem}`}
      </p>
    );
  }
  return (
    <CertificationsPanel
      view={view}
      busy={busy}
      result={result}
      problems={problems}
      onImport={(files) => void importFiles(files)}
      onInclude={(id, included) => void change({ id, included })}
      onKeepExpired={(id, keepExpired) => void change({ id, keepExpired })}
    />
  );
}
