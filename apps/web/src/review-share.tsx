import { type ApiClient, ApiRequestError } from "@draft-loop/client-core/api-client";
import type { ReviewShareContext } from "@draft-loop/ui/host-panels";
import { formatDate } from "@draft-loop/ui/locale-format";
import { t } from "@lingui/core/macro";
import { type FormEvent, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { RecordContext } from "./record-context.js";
import {
  newShareOptions,
  reviewShareCalls,
  type Share,
  type ShareAudience,
  type ShareDays,
  type ShareOptions,
  type ShareState,
  sameOptions,
  shareDays,
  shareEmail,
} from "./review-share-model.js";
import { sharedReviewLink } from "./shared-review-link.js";
import { type SharedReview, SharedReviewView } from "./shared-review-view.js";

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle cx="6" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.5" cy="5.8" r="2.6" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.5" cy="18.2" r="2.6" stroke="currentColor" strokeWidth="1.8" />
      <path d="m8.4 10.7 6.8-3.6m-6.8 6.2 6.8 3.6" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

/** The Share icon beside Copy and Download, and the window it opens. */
export function ReviewShare({
  client,
  runId,
  version,
  unsaved,
}: ReviewShareContext & { readonly client: ApiClient }) {
  const workspaceId = useContext(RecordContext);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="draft-version-icon"
        type="button"
        aria-haspopup="dialog"
        aria-label={t`Share v${version} read-only`}
        title={t`Share v${version} read-only`}
        onClick={() => setOpen(true)}
      >
        <ShareIcon />
      </button>
      {open ? (
        <ReviewShareWindow
          client={client}
          workspaceId={workspaceId}
          runId={runId}
          unsaved={unsaved}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

interface AudienceChoiceProps {
  readonly name: string;
  readonly checked: boolean;
  readonly title: string;
  readonly note: string;
  readonly onChoose: () => void;
}

function AudienceChoice({ name, checked, title, note, onChoose }: AudienceChoiceProps) {
  return (
    <label className="review-share-choice" data-checked={checked}>
      <input type="radio" name={name} checked={checked} onChange={onChoose} />
      <span>
        <strong>{title}</strong>
        <span className="review-share-note">{note}</span>
      </span>
    </label>
  );
}

function ShowRow({
  label,
  on,
  onChange,
}: {
  readonly label: string;
  readonly on: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="review-share-row">
      <span id={id}>{label}</span>
      <button
        type="button"
        role="switch"
        className="review-share-switch"
        aria-checked={on}
        aria-labelledby={id}
        onClick={() => onChange(!on)}
      />
    </div>
  );
}

/** Why a call failed, in the person's words. */
function problemText(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === "review_version_changed") {
      return t`The review has a newer version now. Check it, then share again.`;
    }
    if (error.code === "no_draft") return t`There is no draft to share yet.`;
    if (error.status === 404) {
      return t`This share has ended. Close this window and open it again to share anew.`;
    }
  }
  return t`That did not work. Try again.`;
}

export interface ReviewShareWindowProps {
  readonly client: ApiClient;
  readonly workspaceId: string;
  readonly runId: string;
  readonly unsaved: boolean;
  readonly onClose: () => void;
  /** What the window knows before it reads anything; tests start it filled. */
  readonly initial?: ShareState;
}

/**
 * The Share window: who can open a frozen copy of the review, what they see and until when. A new
 * share changes nothing until its link is created. On a live share, people and dates apply at
 * once, and the copy itself changes only when the person shares it again.
 */
export function ReviewShareWindow({
  client,
  workspaceId,
  runId,
  unsaved,
  onClose,
  initial,
}: ReviewShareWindowProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const calls = useMemo(
    () => reviewShareCalls(client, { workspaceId, runId }),
    [client, workspaceId, runId],
  );
  const [state, setState] = useState<ShareState | undefined>(initial);
  const share = state?.share ?? null;
  const [audience, setAudience] = useState<ShareAudience>(initial?.share?.audience ?? "selected");
  const [emails, setEmails] = useState<readonly string[]>(initial?.share?.emails ?? []);
  const [options, setOptions] = useState<ShareOptions>(initial?.share?.options ?? newShareOptions);
  const [days, setDays] = useState<ShareDays>(30);
  const [typed, setTyped] = useState("");
  const [typedProblem, setTypedProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [said, setSaid] = useState<string>();
  const [preview, setPreview] = useState<SharedReview>();
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element !== null && typeof element.showModal === "function" && !element.open) {
      element.showModal();
    }
  }, []);

  const adopt = (next: Share) => {
    setState((before) => ({ share: next, currentVersion: before?.currentVersion ?? next.version }));
    setAudience(next.audience);
    setEmails(next.emails);
    setOptions(next.options);
  };

  useEffect(() => {
    let current = true;
    void calls.read().then(
      (read) => {
        if (!current) return;
        setState(read);
        if (read.share === null) return;
        setAudience(read.share.audience);
        setEmails(read.share.emails);
        setOptions(read.share.options);
      },
      (error: unknown) => current && setProblem(problemText(error)),
    );
    return () => {
      current = false;
    };
  }, [calls]);

  async function attempt(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    setSaid(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  /** On a live share a change of people applies at once, unless it would leave nobody. */
  function applyPeople(next: { audience?: ShareAudience; emails?: readonly string[] }) {
    const nextAudience = next.audience ?? audience;
    const nextEmails = next.emails ?? emails;
    if (share === null || (nextAudience === "selected" && nextEmails.length === 0)) {
      setAudience(nextAudience);
      setEmails(nextEmails);
      return;
    }
    void attempt(async () => {
      const changed = await calls.change({ audience: nextAudience, emails: nextEmails });
      const kept = options;
      adopt(changed);
      // Switches the person moved but has not shared yet stay as they left them.
      setOptions(kept);
      setSaid(t`Saved.`);
    });
  }

  /** The emails with the one still in the field, or undefined when that one is not an email. */
  function withTyped(): readonly string[] | undefined {
    if (typed.trim() === "") return emails;
    const email = shareEmail(typed);
    if (email === undefined) {
      setTypedProblem(t`This does not look like an email address.`);
      return undefined;
    }
    setTyped("");
    setTypedProblem(undefined);
    return emails.includes(email) ? emails : [...emails, email];
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const next = withTyped();
    if (next !== undefined && next !== emails) applyPeople({ emails: next });
  }

  function remove(email: string) {
    if (share !== null && share.audience === "selected" && emails.length === 1) {
      setProblem(t`This is the last person. Add someone else first, or stop sharing.`);
      return;
    }
    applyPeople({ emails: emails.filter((other) => other !== email) });
  }

  async function copyLink(token: string) {
    try {
      await navigator.clipboard.writeText(sharedReviewLink(window.location.origin, token));
      setSaid(t`Link copied. Send it to your readers.`);
    } catch {
      setSaid(t`Your browser did not allow copying. Select the link and copy it.`);
    }
  }

  function publish() {
    const readers = audience === "selected" ? withTyped() : emails;
    const version = state?.currentVersion;
    if (readers === undefined || version === undefined || version === null) return;
    if (audience === "selected" && readers.length === 0) {
      setTypedProblem(t`Add the email of at least one person.`);
      return;
    }
    void attempt(async () => {
      const next = await calls.publish({
        version,
        audience,
        emails: readers,
        options,
        // A live share keeps its end date when its copy is replaced.
        ...(share === null ? { days } : {}),
      });
      adopt(next);
      if (share === null) await copyLink(next.token);
      else setSaid(t`Readers now see version ${version}.`);
    });
  }

  const currentVersion = state?.currentVersion ?? null;
  const newer = share !== null && currentVersion !== null && currentVersion !== share.version;
  const optionsMoved = share !== null && !sameOptions(options, share.options);
  const sharedVersion = share?.version;

  function openPreview() {
    void attempt(async () => {
      setPreview(
        share !== null && !optionsMoved
          ? await calls.openShared(share.token)
          : await calls.preview(options),
      );
    });
  }

  function stop() {
    void attempt(async () => {
      await calls.stop();
      setState((before) => ({ share: null, currentVersion: before?.currentVersion ?? null }));
      // The next share starts narrow again; what this one showed was chosen for its readers.
      setOptions(newShareOptions);
      setStopping(false);
      setSaid(t`Sharing stopped. The link no longer opens anything.`);
    });
  }

  const until = share === null ? undefined : (formatDate(share.expiresAt) ?? share.expiresAt);

  return (
    <dialog
      ref={dialog}
      className={`review-share${preview === undefined ? "" : " review-share-wide"}`}
      aria-labelledby={`${id}-title`}
      // The review's own shortcuts, such as Approve, never act behind this window.
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        if (preview === undefined) onClose();
        else setPreview(undefined);
      }}
    >
      <header className="review-share-header">
        <div>
          <h2 id={`${id}-title`}>
            {preview === undefined ? t`Share this review` : t`What a reader sees`}
          </h2>
          <p className="review-share-note">
            {share === null
              ? currentVersion === null
                ? t`Read-only`
                : t`Version ${currentVersion} · read-only`
              : t`Version ${sharedVersion ?? 0} is shared until ${until ?? ""}`}
          </p>
        </div>
        <button
          type="button"
          className="button button-quiet review-share-close"
          aria-label={preview === undefined ? t`Close` : t`Back`}
          onClick={() => (preview === undefined ? onClose() : setPreview(undefined))}
        >
          {preview === undefined ? "×" : t`Back`}
        </button>
      </header>
      {preview !== undefined ? (
        <>
          <p className="review-share-note">
            {t`Read it through: a finding can name something the CV leaves out, and a street or a city outside the header is not recognised as a contact detail.`}
          </p>
          <SharedReviewView review={preview} />
        </>
      ) : state === undefined ? (
        problem === undefined ? (
          <p role="status">{t`Reading how this review is shared…`}</p>
        ) : null
      ) : (
        <>
          <fieldset className="review-share-group">
            <legend>{t`Who can open it`}</legend>
            <AudienceChoice
              name={`${id}-audience`}
              checked={audience === "selected"}
              title={t`Selected accounts`}
              note={t`Only the people whose email you add.`}
              onChoose={() => applyPeople({ audience: "selected" })}
            />
            {audience === "selected" ? (
              <div className="review-share-people">
                <form className="review-share-add" onSubmit={add} noValidate>
                  <input
                    type="email"
                    aria-label={t`Email of their Redakloop account`}
                    placeholder={t`Email of their Redakloop account`}
                    autoComplete="off"
                    value={typed}
                    aria-invalid={typedProblem === undefined ? undefined : true}
                    aria-describedby={typedProblem === undefined ? undefined : `${id}-typed`}
                    onChange={(event) => {
                      setTyped(event.target.value);
                      setTypedProblem(undefined);
                    }}
                  />
                  <button type="submit" className="button button-outline">
                    {t`Add`}
                  </button>
                </form>
                {typedProblem === undefined ? null : (
                  <p id={`${id}-typed`} className="problem" role="alert">
                    {typedProblem}
                  </p>
                )}
                {share !== null && share.audience === "all" ? (
                  <p className="review-share-note">
                    {t`Add an email to apply this. Until then, any account with the link can open it.`}
                  </p>
                ) : null}
                {emails.length === 0 ? null : (
                  <ul>
                    {emails.map((email) => (
                      <li className="review-share-row" key={email}>
                        <span>{email}</span>
                        <button
                          type="button"
                          className="button button-quiet"
                          aria-label={t`Remove ${email}`}
                          onClick={() => remove(email)}
                        >
                          {t`Remove`}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
            <AudienceChoice
              name={`${id}-audience`}
              checked={audience === "all"}
              title={t`All Redakloop accounts`}
              note={t`Anyone signed in to Redakloop who has the link. They can pass the link on.`}
              onChoose={() => applyPeople({ audience: "all" })}
            />
          </fieldset>
          <section className="review-share-group" aria-labelledby={`${id}-shows`}>
            <h3 id={`${id}-shows`}>{t`What they see`}</h3>
            <div className="review-share-row">
              <span>{t`The CV and the reviewer's findings`}</span>
              <span className="review-share-note">{t`Always`}</span>
            </div>
            <ShowRow
              label={t`Contact details (email, phone, address, links)`}
              on={options.contactDetails}
              onChange={(on) => setOptions({ ...options, contactDetails: on })}
            />
            <ShowRow
              label={t`Quotes from your documents`}
              on={options.evidenceQuotes}
              onChange={(on) => setOptions({ ...options, evidenceQuotes: on })}
            />
            <ShowRow
              label={t`Your decisions and reasons`}
              on={options.decisions}
              onChange={(on) => setOptions({ ...options, decisions: on })}
            />
            <div className="review-share-row">
              <label htmlFor={`${id}-days`}>{t`Stops on its own`}</label>
              <select
                id={`${id}-days`}
                value={share === null ? days : "kept"}
                onChange={(event) => {
                  const chosen = shareDays.find((count) => String(count) === event.target.value);
                  if (chosen === undefined) return;
                  setDays(chosen);
                  if (share === null) return;
                  void attempt(async () => {
                    const kept = options;
                    adopt(await calls.change({ days: chosen }));
                    setOptions(kept);
                    setSaid(t`Saved.`);
                  });
                }}
              >
                {share === null ? null : <option value="kept">{t`On ${until ?? ""}`}</option>}
                {shareDays.map((count) => (
                  <option key={count} value={count}>
                    {share === null ? t`After ${count} days` : t`${count} days from today`}
                  </option>
                ))}
              </select>
            </div>
          </section>
          {share !== null && (newer || optionsMoved) ? (
            <div className="review-share-newer">
              <p>
                {newer ? (
                  <>
                    <strong>{t`You now have version ${currentVersion ?? 0}.`}</strong>{" "}
                    {t`Readers still see version ${share.version}.`}
                  </>
                ) : (
                  t`Readers do not see this change yet.`
                )}
              </p>
              <button type="button" className="button button-quiet" onClick={publish}>
                {newer ? t`Share version ${currentVersion ?? 0}` : t`Update what they see`}
              </button>
            </div>
          ) : null}
          {unsaved ? (
            <p className="review-share-note">
              {t`You have edits that are not saved yet. Readers get the saved text.`}
            </p>
          ) : null}
          {share === null ? null : (
            <input
              className="review-share-link"
              readOnly
              aria-label={t`Link to send`}
              value={sharedReviewLink(
                typeof window === "undefined" ? "" : window.location.origin,
                share.token,
              )}
              onFocus={(event) => event.target.select()}
            />
          )}
        </>
      )}
      {problem === undefined ? null : (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <p className="review-share-said" role="status">
        {said ?? ""}
      </p>
      {preview !== undefined || state === undefined ? null : stopping ? (
        <div className="review-share-actions" key="stopping">
          <p>{t`Stop sharing? The copy is deleted and the link stops working at once.`}</p>
          <button
            type="button"
            className="button button-outline"
            onClick={() => setStopping(false)}
          >
            {t`Keep sharing`}
          </button>
          <button type="button" className="button button-danger" onClick={stop}>
            {t`Stop sharing`}
          </button>
        </div>
      ) : (
        <div className="review-share-actions" key="actions">
          {share === null ? null : (
            <button
              type="button"
              className="button button-danger review-share-stop"
              onClick={() => setStopping(true)}
            >
              {t`Stop sharing`}
            </button>
          )}
          <button
            type="button"
            className="button button-outline"
            disabled={currentVersion === null}
            onClick={openPreview}
          >
            {t`Preview as a reader`}
          </button>
          {share === null ? (
            <button
              type="button"
              className="button button-primary"
              disabled={currentVersion === null}
              aria-disabled={busy ? true : undefined}
              onClick={publish}
            >
              {busy ? t`Working…` : t`Create link`}
            </button>
          ) : (
            <button
              type="button"
              className="button button-primary"
              onClick={() => void copyLink(share.token)}
            >
              {t`Copy link`}
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
