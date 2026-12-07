import { t } from "@lingui/core/macro";
/**
 * Rebuilding a Career profile from career evidence (#3595). One button opens a card that says what
 * is sent and where, asks which files to read again, and sends only when the person presses Send.
 * It replaces the two bare checkboxes (re-extract, approval) that read like required steps.
 */
import { type ReactNode, useState } from "react";
import { profileApprovalText } from "./profile-status.js";

export function ProfileRebuildCard({
  label = t`Rebuild…`,
  intro = t`Only if your career evidence changed. Makes a new draft for you to review.`,
  busy,
  generating = false,
  disabled = false,
  sourceCount,
  providerName,
  fixtureMode = false,
  fullExtraction,
  estimate,
  onFullExtractionChange,
  onRebuild,
  defaultOpen = false,
}: {
  readonly label?: string;
  readonly intro?: string;
  readonly busy: boolean;
  readonly generating?: boolean;
  /** The profile name is not valid, so nothing can be sent. */
  readonly disabled?: boolean;
  readonly sourceCount?: number | undefined;
  readonly providerName?: string | undefined;
  readonly fixtureMode?: boolean;
  readonly fullExtraction: boolean;
  /** The expected model calls and cost for the current choice, when known. */
  readonly estimate?: ReactNode;
  readonly onFullExtractionChange: (fullExtraction: boolean) => void;
  /** Sends the career evidence; pressing Send is the approval. */
  readonly onRebuild: () => void;
  /** Starts with the card open; the page starts it folded. */
  readonly defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (!open) {
    return (
      <div className="profile-rebuild">
        <button
          className="button button-outline"
          type="button"
          disabled={busy || disabled}
          onClick={() => setOpen(true)}
        >
          {generating ? t`Generating…` : label}
        </button>
        <p className="field-hint">{intro}</p>
      </div>
    );
  }
  const choices = [
    {
      full: false,
      title: t`Only changed files`,
      effect: t`Recommended. Reads again only the files that changed.`,
    },
    {
      full: true,
      title: t`All files again`,
      effect: t`Reads every file again. Slower, and uses more model calls.`,
    },
  ] as const;
  return (
    <section className="profile-rebuild-card" aria-label={t`Rebuild your profile`}>
      <p className="profile-rebuild-sent">
        {profileApprovalText({ mode: "update", sourceCount, providerName, fixtureMode })}
      </p>
      <fieldset className="profile-rebuild-choices" aria-label={t`Which files to read again`}>
        {choices.map((choice) => (
          <button
            key={String(choice.full)}
            className="profile-rebuild-choice"
            type="button"
            aria-pressed={fullExtraction === choice.full}
            onClick={() => onFullExtractionChange(choice.full)}
          >
            <strong>{choice.title}</strong>
            <span>{choice.effect}</span>
          </button>
        ))}
      </fieldset>
      {estimate}
      <div className="profile-rebuild-actions">
        <button
          className="button button-primary"
          type="button"
          disabled={busy || disabled}
          onClick={() => {
            setOpen(false);
            onRebuild();
          }}
        >{t`Send and rebuild`}</button>
        <button
          className="button button-quiet"
          type="button"
          onClick={() => {
            onFullExtractionChange(false);
            setOpen(false);
          }}
        >{t`Cancel`}</button>
      </div>
    </section>
  );
}
