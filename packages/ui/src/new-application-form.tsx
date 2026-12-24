import { documentLanguageLabel } from "@draft-loop/domain/document-language";
import { t } from "@lingui/core/macro";
import { type RefObject, useRef, useState } from "react";
import type { ApplicationSummaryView } from "./application-contract.js";
import type { ApplicationFolderView } from "./application-folder-contract.js";
import {
  DocumentLanguageSelect,
  JobLanguageProposal,
  proposedJobLanguage,
} from "./application-language.js";
import { ChosenForYou } from "./chosen-for-you.js";
import { useDisplayPreference } from "./display-preference.js";
import {
  emptyNewApplicationDraft,
  type NewApplicationDraft,
  type NewApplicationJob,
  type NewApplicationJobKind,
  newApplicationJobFileAccept,
  newApplicationJobInput,
  newApplicationJobProblem,
  newApplicationProblem,
  withChosenJobFile,
} from "./new-application-model.js";
import { useModalFocusTrap } from "./review.js";
import { ScreenHint } from "./screen-hint.js";
import { redakloopDecides } from "./simple-path.js";
import { simplePathDraft } from "./simple-path-application.js";

export interface NewApplicationFormViewProps {
  readonly draft: NewApplicationDraft;
  readonly busy: boolean;
  /** Why the host refused to create the application, shown in the form. */
  readonly errorMessage: string | null;
  readonly dialogRef?: RefObject<HTMLDivElement | null>;
  /** False hides the job page address, leaving pasted text or a file. */
  readonly jobPagesAllowed?: boolean;
  readonly onDraftChange: (draft: NewApplicationDraft) => void;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
  /** The workspace's folders; the form offers a folder only when there is one. */
  readonly folders?: readonly ApplicationFolderView[];
  /** The chosen folder id, or "" for no folder. */
  readonly folderId?: string;
  readonly onFolderChange?: (folderId: string) => void;
  /** True offers the document language, with the pasted job's own language as a proposal. */
  readonly languageChoice?: boolean;
  /**
   * `replace-job` shows only the job posting part, to replace an existing application's job:
   * no name, folder or language, and Cancel keeps the job it has.
   */
  readonly purpose?: "create" | "replace-job";
}

/**
 * Home's New application form: a name and the job, pasted, a job page the person approves
 * fetching, or an attached file whose text the host keeps (#1810). Everything else happens on the
 * application screen's three steps.
 */
export function NewApplicationFormView({
  draft,
  busy,
  errorMessage,
  dialogRef,
  jobPagesAllowed = true,
  onDraftChange,
  onSubmit,
  onCancel,
  folders = [],
  folderId = "",
  onFolderChange,
  languageChoice = false,
  purpose = "create",
}: NewApplicationFormViewProps) {
  const replacing = purpose === "replace-job";
  // On the simple path Redakloop names the application and picks its language from the job when
  // the person leaves them (#3609); the fields stay there to change.
  const { preference } = useDisplayPreference();
  const decidesName = redakloopDecides(preference.mode, "application-name");
  const decidesLanguage = redakloopDecides(preference.mode, "cv-language");
  const completed = decidesName ? simplePathDraft(draft, languageChoice && decidesLanguage) : draft;
  const problem = replacing ? newApplicationJobProblem(draft) : newApplicationProblem(completed);
  const proposal =
    languageChoice && !replacing && draft.jobKind === "text"
      ? proposedJobLanguage(draft.jobText, draft.language)
      : undefined;
  const chosenLanguage =
    decidesLanguage && proposal !== undefined && draft.language === "" ? proposal : undefined;
  const kindButton = (kind: NewApplicationJobKind, label: string) => (
    <button
      className="view-toggle-option"
      type="button"
      aria-pressed={draft.jobKind === kind}
      disabled={busy}
      onClick={() => onDraftChange({ ...draft, jobKind: kind })}
    >
      {label}
    </button>
  );
  // The simple path needs only the job: the rest is chosen from it and folded, with what was
  // chosen on the folded line (#4038).
  const simple = !replacing && decidesName;
  const nameAndFolder = (
    <>
      {replacing ? null : (
        <label className="new-application-field">
          <span>{decidesName ? t`Name (optional)` : t`Name`}</span>
          <input
            type="text"
            value={draft.name}
            maxLength={120}
            disabled={busy}
            placeholder={
              decidesName && draft.name.trim() === "" && completed.name !== t`New application`
                ? completed.name
                : t`Company and role`
            }
            onChange={(event) => onDraftChange({ ...draft, name: event.target.value })}
          />
        </label>
      )}
      {replacing || folders.length === 0 || onFolderChange === undefined ? null : (
        <label className="new-application-field">
          <span>{t`Folder`}</span>
          <select
            value={folderId}
            disabled={busy}
            onChange={(event) => onFolderChange(event.target.value)}
          >
            <option value="">{t`No folder`}</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
  const language =
    languageChoice && !replacing ? (
      <div className="new-application-field">
        <DocumentLanguageSelect
          value={draft.language}
          disabled={busy}
          onChange={(language) => onDraftChange({ ...draft, language })}
        />
        {chosenLanguage !== undefined ? (
          <ChosenForYou
            choices={[t`Written in ${documentLanguageLabel(chosenLanguage)}, like the job ad`]}
          />
        ) : proposal === undefined ? null : (
          <JobLanguageProposal
            language={proposal}
            disabled={busy}
            onAccept={() => onDraftChange({ ...draft, language: proposal })}
          />
        )}
      </div>
    ) : null;
  const folderName = folders.find((folder) => folder.id === folderId)?.name;
  const languageCode = completed.language;
  const moreNote = [
    completed.name === t`New application` || completed.name.trim() === ""
      ? t`Name from the job`
      : completed.name.trim(),
    folders.length === 0 ? null : (folderName ?? t`No folder`),
    !languageChoice
      ? null
      : languageCode === ""
        ? t`Your default language`
        : documentLanguageLabel(languageCode),
  ]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <div className="modal-backdrop">
      <div
        className={`modal-card new-application-dialog${simple ? " new-application-simple" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-application-title"
        aria-describedby="new-application-copy"
        {...(replacing ? { "data-purpose": "replace-job" } : {})}
        ref={dialogRef}
      >
        <form
          className="new-application-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && problem === null) onSubmit();
          }}
        >
          {replacing ? (
            <>
              <h2 id="new-application-title">{t`Replace the job description`}</h2>
              <p
                className="modal-copy"
                id="new-application-copy"
              >{t`Edit the job description, or give another one. Its requirements are then extracted again. Cancel keeps the current description and its requirements.`}</p>
            </>
          ) : (
            <>
              <h2 id="new-application-title">{t`New application`}</h2>
              <ScreenHint screen="new-application" />
              {simple ? (
                <p
                  className="modal-copy"
                  id="new-application-copy"
                >{t`Give the job and Redakloop reads what it asks for. It is tuned for software and tech roles so far, so check drafts for other jobs more closely.`}</p>
              ) : (
                <>
                  <p
                    className="modal-copy"
                    id="new-application-copy"
                  >{t`Name the role and give its job posting. The application then opens on its three steps, starting with extracting and reviewing the requirements.`}</p>
                  <p className="subtle">{t`Redakloop is tuned and tested on software and tech roles so far. It works for other jobs too, so check those drafts a little more closely. Support for more professions is on our roadmap.`}</p>
                </>
              )}
            </>
          )}
          {simple ? null : nameAndFolder}
          <fieldset className="model-editor-mode">
            <legend className={simple ? "sr-only" : undefined}>{t`Job posting`}</legend>
            <div className="view-toggle">
              {kindButton("text", t`Paste text`)}
              {jobPagesAllowed ? kindButton("url", t`Job page address`) : null}
              {kindButton("file", t`Attach file`)}
            </div>
          </fieldset>
          <div className="new-application-job">
            {/* Holds the job area at the pasted text's height, the tallest option, so switching
                between the three options never resizes the dialog. */}
            <div className="new-application-field new-application-job-sizer" aria-hidden="true">
              <span>{"\u00a0"}</span>
              <textarea rows={8} tabIndex={-1} disabled readOnly value="" />
            </div>
            {draft.jobKind === "file" ? (
              <label className="new-application-field">
                <span>{t`Job description file`}</span>
                <input
                  type="file"
                  accept={newApplicationJobFileAccept}
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file === undefined) return;
                    void withChosenJobFile(draft, file).then(onDraftChange);
                  }}
                />
                <span className="subtle">
                  {draft.jobFile === null
                    ? t`A PDF, DOCX, Markdown or plain text file. Only its text is kept, as if pasted.`
                    : t`${draft.jobFile.name} is ready. Only its text is kept, as if pasted.`}
                </span>
              </label>
            ) : draft.jobKind === "text" ? (
              <label className="new-application-field">
                <span className={simple ? "sr-only" : undefined}>{t`Job description`}</span>
                <textarea
                  value={draft.jobText}
                  rows={8}
                  disabled={busy}
                  placeholder={t`Paste the job description`}
                  onChange={(event) => onDraftChange({ ...draft, jobText: event.target.value })}
                />
              </label>
            ) : (
              <div className="new-application-job-option">
                <label className="new-application-field">
                  <span>{t`Job page address`}</span>
                  <input
                    type="url"
                    value={draft.jobUrl}
                    disabled={busy}
                    placeholder={t`https://`}
                    onChange={(event) => onDraftChange({ ...draft, jobUrl: event.target.value })}
                  />
                </label>
                <label className="new-application-approval">
                  <input
                    type="checkbox"
                    checked={draft.urlApproved}
                    disabled={busy}
                    onChange={(event) =>
                      onDraftChange({ ...draft, urlApproved: event.target.checked })
                    }
                  />
                  <span>{t`I approve Redakloop fetching this page. It is read only when you extract requirements on the application's first step, never before.`}</span>
                </label>
              </div>
            )}
          </div>
          {simple ? (
            <details className="new-application-more">
              <summary>
                <span>{t`More options`}</span>
                <span className="new-application-more-note">{moreNote}</span>
              </summary>
              <div className="new-application-more-body">
                {nameAndFolder}
                {language}
              </div>
            </details>
          ) : (
            language
          )}
          {errorMessage === null ? null : (
            <p className="setup-blocker" role="alert">
              {errorMessage}
            </p>
          )}
          {/* Always present, so a problem appearing or clearing never shifts the buttons. */}
          <p
            className="subtle new-application-problem"
            {...(problem === null ? {} : { id: "new-application-problem" })}
          >
            {problem}
          </p>
          <div className="new-application-actions">
            <button
              className="button button-quiet"
              type="button"
              onClick={onCancel}
            >{t`Cancel`}</button>
            <button
              className="button button-primary"
              type="submit"
              disabled={busy || problem !== null}
              {...(problem === null ? {} : { "aria-describedby": "new-application-problem" })}
            >
              {replacing
                ? busy
                  ? t`Saving…`
                  : t`Replace and extract again`
                : busy
                  ? t`Creating…`
                  : t`Create application`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Creates the application, in the chosen folder and language when they are given. */
export type CreateApplication = (
  name: string,
  job: NewApplicationJob,
  folderId?: string,
  language?: string,
) => Promise<ApplicationSummaryView>;

export type NewApplicationSubmission =
  | { readonly kind: "invalid"; readonly problem: string }
  | { readonly kind: "created"; readonly application: ApplicationSummaryView }
  | { readonly kind: "failed"; readonly message: string };

/**
 * Creates the application from a valid draft: the trimmed name and the pasted text, approved URL
 * or attached file, as the application port takes them. An invalid draft calls nothing.
 */
export async function submitNewApplication(
  draft: NewApplicationDraft,
  createApplication: CreateApplication,
  folderId = "",
): Promise<NewApplicationSubmission> {
  const problem = newApplicationProblem(draft);
  if (problem !== null) return { kind: "invalid", problem };
  try {
    const name = draft.name.trim();
    const job = newApplicationJobInput(draft);
    const application = await (draft.language !== ""
      ? createApplication(name, job, folderId === "" ? undefined : folderId, draft.language)
      : folderId === ""
        ? createApplication(name, job)
        : createApplication(name, job, folderId));
    return { kind: "created", application };
  } catch (reason: unknown) {
    return {
      kind: "failed",
      message:
        reason instanceof Error && reason.message.trim() !== ""
          ? reason.message
          : t`The application could not be created.`,
    };
  }
}

export interface NewApplicationDialogProps {
  /** The application port's create call, scoped to the open workspace. */
  readonly createApplication: CreateApplication;
  /** Opens the created application; the dialog closes itself first. */
  readonly onCreated: (application: ApplicationSummaryView) => void;
  readonly onClose: () => void;
  /** False offers pasted text or a file, for a host that fetches no job page. */
  readonly jobPagesAllowed?: boolean;
  /** The workspace's folders, offered as an optional folder for the new application. */
  readonly folders?: readonly ApplicationFolderView[];
  /** True offers the document language; the host can then set it. */
  readonly languageChoice?: boolean;
}

/** The form as a modal: it traps the focus, Escape cancels, and a failure stays in the form. */
export function NewApplicationDialog({
  createApplication,
  onCreated,
  onClose,
  jobPagesAllowed = true,
  folders = [],
  languageChoice = false,
}: NewApplicationDialogProps) {
  const [draft, setDraft] = useState<NewApplicationDraft>(emptyNewApplicationDraft);
  const { preference } = useDisplayPreference();
  const [folderId, setFolderId] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const creatingRef = useRef(false);
  const close = () => {
    if (!creatingRef.current) onClose();
  };
  useModalFocusTrap(true, dialogRef, close);

  const create = async () => {
    const completed = redakloopDecides(preference.mode, "application-name")
      ? simplePathDraft(draft, languageChoice && redakloopDecides(preference.mode, "cv-language"))
      : draft;
    if (creatingRef.current || newApplicationProblem(completed) !== null) return;
    creatingRef.current = true;
    setCreating(true);
    setError(null);
    const outcome = await submitNewApplication(completed, createApplication, folderId);
    creatingRef.current = false;
    if (outcome.kind === "created") {
      onClose();
      onCreated(outcome.application);
      return;
    }
    setError(outcome.kind === "failed" ? outcome.message : outcome.problem);
    setCreating(false);
  };

  return (
    <NewApplicationFormView
      draft={draft}
      busy={creating}
      errorMessage={error}
      dialogRef={dialogRef}
      jobPagesAllowed={jobPagesAllowed}
      onDraftChange={setDraft}
      onSubmit={() => void create()}
      onCancel={close}
      folders={folders}
      folderId={folderId}
      onFolderChange={setFolderId}
      languageChoice={languageChoice}
    />
  );
}
