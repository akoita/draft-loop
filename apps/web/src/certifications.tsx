import type { ApiClient } from "@draft-loop/client-core/api-client";
import { PageSection } from "@draft-loop/ui/page-sections";
import { useShortList } from "@draft-loop/ui/short-list";
import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { keepDrafts, keptDrafts } from "./certification-drafts.js";
import { CertificationForm, CertificationReview } from "./certification-review.js";
import {
  type CertificationDraft,
  draftFrom,
  entryOf,
  fileRole,
  joinedDrafts,
  maximumFileBytes,
  maximumFolderFiles,
  pathOf,
  sharedWords,
} from "./certification-review-model.js";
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
  isRefusedFile,
  leftOutText,
  noCounts,
  unopenedText,
} from "./certifications-model.js";
import { PreviewTag } from "./preview-tag.js";
import { useRecordId } from "./record-context.js";
import { SettingSwitch } from "./setting-switch.js";

const route = "/v1/workspaces/{workspaceId}/career-certifications";

export interface CertificationsPanelProps {
  readonly view: CareerCertifications;
  readonly busy: boolean;
  /** What the last import did. */
  readonly result?: string | undefined;
  readonly problems: readonly string[];
  /** How far a reading is, while it runs. */
  readonly progress?: { readonly done: number; readonly of: number } | undefined;
  /** What the last files seem to be, until the person adds them or cancels. */
  readonly drafts?: readonly CertificationDraft[];
  /** The list was found on an earlier visit. */
  readonly restored?: boolean;
  readonly onImport: (files: readonly File[], folder: boolean) => void;
  readonly onDrafts?: (drafts: readonly CertificationDraft[]) => void;
  readonly onAddDrafts?: () => void;
  readonly onAddOne?: (draft: CertificationDraft) => Promise<boolean>;
  readonly onInclude: (id: string, included: boolean) => void;
}

function CertificationRow({
  entry,
  busy,
  onInclude,
}: {
  readonly entry: CareerCertification;
  readonly busy: boolean;
  readonly onInclude: CertificationsPanelProps["onInclude"];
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
            {entry.expired ? (
              <p>{t`New CVs still mention it, and say that it has expired.`}</p>
            ) : null}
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
    </li>
  );
}

/** Takes badge files and a LinkedIn list, and shows each certification they gave. */
export function CertificationsPanel({
  view,
  busy,
  result,
  problems,
  progress,
  drafts = [],
  restored = false,
  onImport,
  onDrafts = () => undefined,
  onAddDrafts = () => undefined,
  onAddOne = async () => false,
  onInclude,
}: CertificationsPanelProps) {
  const id = useId();
  const { certifications } = view;
  const { shown, toggle } = useShortList(certifications);
  const chooser = (folder: boolean) => (
    <input
      id={`${id}-${folder ? "folder" : "files"}`}
      type="file"
      multiple
      {...(folder ? { webkitdirectory: "" } : { accept: certificationFileTypes })}
      disabled={busy}
      aria-describedby={`${id}-help`}
      onChange={(event) => {
        const files = [...(event.target.files ?? [])];
        // Cleared, so choosing the same files again imports them again.
        event.target.value = "";
        if (files.length > 0) onImport(files, folder);
      }}
    />
  );
  const done = progress?.done ?? 0;
  const total = progress?.of ?? 0;
  return (
    <PageSection
      id="evidence-certifications"
      title={t`Certifications`}
      count={certifications.length}
      className="repository-facts"
    >
      <PreviewTag preview={view.preview} />
      <p>
        {t`Add your certificates and badges, or the certifications list from your LinkedIn data. Redakloop adds each certification to your profile with its dates and source.`}
      </p>
      <div aria-live="polite" className="certification-result">
        {busy ? <p>{total === 0 ? t`Working…` : t`Reading file ${done} of ${total}…`}</p> : null}
        {result === undefined || busy ? null : <p>{result}</p>}
      </div>
      {problems.length === 0 ? null : (
        <div className="problem certification-result" role="alert">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
      {drafts.length === 0 ? null : (
        <CertificationReview
          drafts={drafts}
          restored={restored}
          busy={busy}
          onChange={onDrafts}
          onAdd={onAddDrafts}
          onCancel={() => onDrafts([])}
        />
      )}
      <div className="certification-import">
        <label htmlFor={`${id}-folder`}>{t`A folder, with its subfolders`}</label>
        {chooser(true)}
        <label htmlFor={`${id}-files`}>{t`Or one or more files`}</label>
        {chooser(false)}
        <p id={`${id}-help`} className="muted">
          {t`Certificates in PDF, badges in PNG or JSON, or Certifications.csv from LinkedIn. You check what a PDF says before it is added; a badge or a LinkedIn list is added at once. The files are read without AI, and the issuer is not asked to confirm them.`}
        </p>
      </div>
      <details>
        <summary>{t`How to get your LinkedIn list`}</summary>
        <p>
          {t`On LinkedIn, open Settings, then Data privacy, then Get a copy of your data. When your archive is ready, download the ZIP, open it and choose Certifications.csv here.`}
        </p>
      </details>
      <CertificationForm busy={busy} onAdd={onAddOne} />
      {certifications.length === 0 ? (
        <p className="muted">{t`No certification has been added yet.`}</p>
      ) : (
        <ul className="repository-list">
          {shown.map((entry) => (
            <CertificationRow key={entry.id} entry={entry} busy={busy} onInclude={onInclude} />
          ))}
        </ul>
      )}
      {toggle}
    </PageSection>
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
  const [progress, setProgress] = useState<CertificationsPanelProps["progress"]>(undefined);
  const [drafts, setDrafts] = useState<readonly CertificationDraft[]>([]);
  const [restored, setRestored] = useState(false);
  const latest = useRef<CareerCertifications | undefined>(undefined);
  const latestDrafts = useRef<readonly CertificationDraft[]>([]);
  /** Whose list this browser keeps; unknown until the account is read. */
  const owner = useRef<string | undefined>(undefined);

  /** Kept at once, so a reload or another page loses nothing. */
  const changeDrafts = useCallback((next: readonly CertificationDraft[]) => {
    latestDrafts.current = next;
    setDrafts(next);
    if (next.length === 0) setRestored(false);
    if (owner.current !== undefined) keepDrafts(owner.current, next);
  }, []);

  useEffect(() => {
    let current = true;
    client.call("GET /v1/me", {}).then(
      (me) => {
        if (!current) return;
        owner.current = `${me.kind === "member" ? me.memberId : me.kind}/${workspaceId}`;
        const kept = keptDrafts(owner.current);
        const found = latestDrafts.current;
        if (kept.length > 0) setRestored(true);
        if (kept.length > 0 || found.length > 0) {
          changeDrafts(joinedDrafts(kept, found, latest.current?.certifications ?? []));
        }
      },
      // Without the account the list lasts as long as the page.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [client, workspaceId, changeDrafts]);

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

  /**
   * One file after the other: each import saves its own profile version. In a folder, a file that
   * is no certificate is counted; chosen by itself, it is answered with a reason.
   */
  const importFiles = (files: readonly File[], folder: boolean) =>
    act(async () => {
      const usable = files.filter((file) => !folder || fileRole(pathOf(file)) !== undefined);
      const read = usable.slice(0, maximumFolderFiles);
      const shared = sharedWords(read.map(pathOf));
      const found: CertificationDraft[] = [];
      const refused: string[] = [];
      const unopened: string[] = [];
      let counts = noCounts;
      let imports = 0;
      let leftOut = files.length - usable.length;
      for (const [index, file] of read.entries()) {
        setProgress({ done: index + 1, of: read.length });
        const path = pathOf(file);
        const role = fileRole(path);
        const refuse = (reason: string) => refused.push(`${path}: ${reason}`);
        if (file.size > maximumFileBytes) {
          if (folder) leftOut += 1;
          else refuse(t`This file is larger than 5 MB.`);
          continue;
        }
        // Read whole first: a file kept only in the cloud can fail here, and only that file.
        const content = await file.arrayBuffer().catch(() => undefined);
        if (content === undefined) {
          unopened.push(path);
          continue;
        }
        const upload = {
          path: { workspaceId },
          body: new Blob([content]),
          contentType: "application/octet-stream" as const,
        };
        try {
          if (role === "picture") {
            found.push(draftFrom(path, undefined, shared));
          } else if (role === "pdf") {
            const answer = await client.call(`POST ${route}/pdf`, upload);
            if (answer.certificate !== "no" || !folder) found.push(draftFrom(path, answer, shared));
            else leftOut += 1;
          } else {
            const { imported, certifications } = await client.call(`POST ${route}`, upload);
            counts = addCounts(counts, imported);
            imports += 1;
            take({ certifications });
          }
        } catch (error) {
          // A picture of a certificate still has a name to start from.
          if (isRefusedFile(error, "file_image_without_badge")) {
            found.push(draftFrom(path, undefined, shared));
          } else if (folder && isRefusedFile(error)) {
            leftOut += 1;
          } else {
            refuse(certificationsProblem(error));
            // Every other file would meet the same refusal.
            if (!isRefusedFile(error)) break;
          }
        }
      }
      setProgress(undefined);
      changeDrafts(joinedDrafts(latestDrafts.current, found, latest.current?.certifications ?? []));
      const tooMany = usable.length - read.length;
      setResult(
        [
          ...(imports > 0 ? [importText(counts)] : []),
          ...(folder && found.length === 0 && imports === 0
            ? [t`No certificate was found in this folder.`]
            : []),
          ...(leftOut > 0 ? [leftOutText(leftOut)] : []),
          ...(tooMany > 0
            ? [
                t`Only the first ${maximumFolderFiles} files were read. Choose a smaller folder for the others.`,
              ]
            : []),
        ].join(" ") || undefined,
      );
      setProblems(unopened.length > 0 ? [...refused, unopenedText(unopened)] : refused);
    });

  /** Adds what the person typed or checked, and answers whether it worked. */
  const addDrafts = async (chosen: readonly CertificationDraft[]): Promise<boolean> => {
    let added = false;
    await act(async () => {
      try {
        const { imported, certifications } = await client.call(`POST ${route}/entries`, {
          path: { workspaceId },
          body: { certifications: chosen.map(entryOf) },
        });
        take({ certifications });
        setResult(importText(imported));
        added = true;
      } catch (error) {
        setProblems([certificationsProblem(error)]);
      }
    });
    return added;
  };

  const include = (id: string, included: boolean) =>
    act(async () => {
      try {
        take(await client.call(`PUT ${route}`, { path: { workspaceId }, body: { id, included } }));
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
      progress={progress}
      drafts={drafts}
      restored={restored}
      onImport={(files, folder) => void importFiles(files, folder)}
      onDrafts={changeDrafts}
      onAddDrafts={() =>
        void addDrafts(drafts.filter(({ chosen }) => chosen)).then((added) => {
          if (added) changeDrafts([]);
        })
      }
      onAddOne={(draft) => addDrafts([draft])}
      onInclude={(id, included) => void include(id, included)}
    />
  );
}
