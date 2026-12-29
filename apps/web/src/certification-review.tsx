import { t } from "@lingui/core/macro";
import { type FormEvent, useId, useState } from "react";
import { type CertificationDraft, datePattern, emptyDraft } from "./certification-review-model.js";
import { certificationDate } from "./certifications-model.js";

/** The details of one certification. Fields of one that is not chosen are not checked. */
function CertificationFields({
  draft,
  disabled,
  onChange,
}: {
  readonly draft: CertificationDraft;
  readonly disabled: boolean;
  readonly onChange: (change: Partial<CertificationDraft>) => void;
}) {
  const id = useId();
  const date = (field: "issuedOn" | "expiresOn", label: string) => (
    <div className="certification-field">
      <label htmlFor={`${id}-${field}`}>{label}</label>
      <input
        id={`${id}-${field}`}
        type="text"
        autoComplete="off"
        placeholder={t`2025-07`}
        pattern={datePattern}
        title={t`A year, a month or a day: 2025, 2025-07 or 2025-07-14`}
        disabled={disabled}
        value={draft[field]}
        onChange={(event) => onChange({ [field]: event.target.value })}
      />
    </div>
  );
  return (
    <div className="certification-fields">
      <div className="certification-field certification-field-wide">
        <label htmlFor={`${id}-name`}>{t`Name`}</label>
        <input
          id={`${id}-name`}
          type="text"
          autoComplete="off"
          required
          maxLength={200}
          disabled={disabled}
          value={draft.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </div>
      <div className="certification-field">
        <label htmlFor={`${id}-issuer`}>{t`Issuer`}</label>
        <input
          id={`${id}-issuer`}
          type="text"
          autoComplete="off"
          maxLength={200}
          disabled={disabled}
          value={draft.issuer}
          onChange={(event) => onChange({ issuer: event.target.value })}
        />
      </div>
      <div className="certification-field">
        <label htmlFor={`${id}-kind`}>{t`Type`}</label>
        <select
          id={`${id}-kind`}
          disabled={disabled}
          value={draft.kind}
          onChange={(event) =>
            onChange({ kind: event.target.value === "course" ? "course" : "certification" })
          }
        >
          <option value="certification">{t`Certification`}</option>
          <option value="course">{t`Course`}</option>
        </select>
      </div>
      {date("issuedOn", t`Issued`)}
      {date("expiresOn", t`Expires`)}
      <div className="certification-field certification-field-wide">
        <label htmlFor={`${id}-url`}>{t`Link`}</label>
        <input
          id={`${id}-url`}
          type="url"
          autoComplete="off"
          pattern="https://.*"
          title={t`An address that starts with https://`}
          maxLength={500}
          disabled={disabled}
          value={draft.url}
          onChange={(event) => onChange({ url: event.target.value })}
        />
      </div>
    </div>
  );
}

/** What is known in one line, with its fields folded until the person corrects them. */
function DraftDetails({
  draft,
  busy,
  onChange,
}: {
  readonly draft: CertificationDraft;
  readonly busy: boolean;
  readonly onChange: (change: Partial<CertificationDraft>) => void;
}) {
  const { fileDate, issuer, issuedOn, expiresOn } = draft;
  // Kept as it was at first, so typing a missing name does not fold the fields.
  const [nameless] = useState(draft.name === "");
  const [issuerless] = useState(issuer === "");
  const id = useId();
  const madeOn = fileDate === undefined ? "" : certificationDate(fileDate);
  // A date the person is still typing is shown as it stands.
  const shown = (date: string) =>
    new RegExp(`^(?:${datePattern})$`, "u").test(date) ? certificationDate(date) : date;
  const [issued, until] = [shown(issuedOn), shown(expiresOn)];
  const known = [
    draft.kind === "course" ? t`Course` : t`Certification`,
    issuer === "" ? t`no issuer` : issuer,
    issued === "" ? t`no date` : t`issued ${issued}`,
    ...(until === "" ? [] : [t`until ${until}`]),
  ].join(" · ");
  return (
    <>
      {/* A field the browser refuses must be visible to say why. */}
      <details
        open={nameless || undefined}
        onInvalidCapture={(event) => {
          event.currentTarget.open = true;
        }}
      >
        <summary>
          {known} <span className="certification-edit">{t`Edit`}</span>
        </summary>
        <CertificationFields draft={draft} disabled={busy} onChange={onChange} />
      </details>
      {/* Asked for at once: many certificates name their issuer only in a logo. */}
      {issuerless && !nameless ? (
        <div className="certification-field certification-issuer">
          <label htmlFor={`${id}-asked`}>{t`Who issued it?`}</label>
          <input
            id={`${id}-asked`}
            type="text"
            autoComplete="off"
            maxLength={200}
            disabled={busy}
            value={issuer}
            onChange={(event) => onChange({ issuer: event.target.value })}
          />
        </div>
      ) : null}
      {fileDate === undefined || issuedOn !== "" ? null : (
        <button
          type="button"
          className="button button-outline certification-file-date"
          disabled={busy}
          onClick={() => onChange({ issuedOn: fileDate })}
        >
          {t`Use ${madeOn}, the day the file was made`}
        </button>
      )}
    </>
  );
}

/** What the chosen files seem to be, to correct and add together. */
export function CertificationReview({
  drafts,
  restored = false,
  busy,
  onChange,
  onAdd,
  onCancel,
}: {
  readonly drafts: readonly CertificationDraft[];
  /** The list was found on an earlier visit. */
  readonly restored?: boolean;
  readonly busy: boolean;
  readonly onChange: (drafts: readonly CertificationDraft[]) => void;
  readonly onAdd: () => void;
  readonly onCancel: () => void;
}) {
  const id = useId();
  const chosen = drafts.filter((draft) => draft.chosen).length;
  const change = (key: string, values: Partial<CertificationDraft>) =>
    onChange(drafts.map((draft) => (draft.key === key ? { ...draft, ...values } : draft)));
  return (
    <form
      className="certification-review"
      aria-labelledby={`${id}-heading`}
      onSubmit={(event) => {
        event.preventDefault();
        onAdd();
      }}
    >
      <h3 id={`${id}-heading`}>{t`Check what was found`}</h3>
      <p>
        {t`Redakloop read these details from the certificates and from the names of their files and folders. Correct them, and untick what you do not want.`}
      </p>
      <p>
        {restored
          ? t`This list waits from your last visit, with your corrections. It stays in this browser until you add it, cancel or sign out.`
          : t`The list stays in this browser until you add it, cancel or sign out.`}
      </p>
      <ul className="repository-list certification-drafts">
        {drafts.map((draft, index) => (
          <li key={draft.key} className="repository-row">
            <label className="certification-choice">
              <input
                type="checkbox"
                checked={draft.chosen}
                disabled={busy}
                aria-describedby={`${id}-${index}`}
                onChange={(event) => change(draft.key, { chosen: event.target.checked })}
              />
              <span>{draft.name === "" ? t`No name found` : draft.name}</span>
            </label>
            <p id={`${id}-${index}`} className="muted">
              {draft.doubt === "listed" ? (
                <span className="evidence-file-tag">{t`Already in your list`}</span>
              ) : draft.doubt === "unclear" ? (
                <span className="evidence-file-tag">{t`Not sure`}</span>
              ) : null}{" "}
              {draft.path}
            </p>
            {draft.chosen ? (
              <DraftDetails
                draft={draft}
                busy={busy}
                onChange={(values) => change(draft.key, values)}
              />
            ) : null}
          </li>
        ))}
      </ul>
      <div className="actions certification-review-actions">
        <p>{t`Not in your profile yet.`}</p>
        <button type="submit" className="button button-primary" disabled={busy || chosen === 0}>
          {t`Add ${chosen} to my profile`}
        </button>
        <button type="button" className="button button-outline" disabled={busy} onClick={onCancel}>
          {t`Cancel`}
        </button>
      </div>
    </form>
  );
}

/** One certification typed by hand. */
export function CertificationForm({
  busy,
  onAdd,
}: {
  readonly busy: boolean;
  /** Answers whether it was added, which empties the form. */
  readonly onAdd: (draft: CertificationDraft) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(emptyDraft);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await onAdd(draft)) setDraft(emptyDraft);
  };
  return (
    <details>
      <summary>{t`Add one by hand, with its link`}</summary>
      <form onSubmit={(event) => void submit(event)}>
        <CertificationFields
          draft={draft}
          disabled={busy}
          onChange={(values) => setDraft((held) => ({ ...held, ...values }))}
        />
        <p className="muted">
          {t`The link, for example a Credly page, is kept with the certification. Redakloop does not open it.`}
        </p>
        <button type="submit" className="button button-outline" disabled={busy}>
          {t`Add to my profile`}
        </button>
      </form>
    </details>
  );
}
