import { t } from "@lingui/core/macro";
import { useRef, useState } from "react";
import { NewApplicationFormView } from "./new-application-form.js";
import {
  type NewApplicationDraft,
  type NewApplicationJob,
  newApplicationJobInput,
  newApplicationJobProblem,
} from "./new-application-model.js";
import { useModalFocusTrap } from "./review.js";

export interface ReplaceJobDialogProps {
  /** The form filled with the application's job as it is now; see `replaceJobDraft`. */
  readonly initialDraft: NewApplicationDraft;
  /** Replaces the application's job; a refusal stays in the dialog. */
  readonly replaceJob: (job: NewApplicationJob) => Promise<void>;
  /** Called once the job was replaced; the dialog closes itself first. */
  readonly onReplaced: () => void;
  /** Closes without changing anything: the current job and its requirements stay. */
  readonly onClose: () => void;
  /** False offers pasted text or a file, for a host that fetches no job page. */
  readonly jobPagesAllowed?: boolean;
}

/**
 * Replacing an application's job in the New application dialog's job posting part, filled with
 * the current description so a slip costs nothing: Cancel or Escape keeps everything.
 */
export function ReplaceJobDialog({
  initialDraft,
  replaceJob,
  onReplaced,
  onClose,
  jobPagesAllowed = true,
}: ReplaceJobDialogProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const savingRef = useRef(false);
  const close = () => {
    if (!savingRef.current) onClose();
  };
  useModalFocusTrap(true, dialogRef, close);

  const save = async () => {
    if (savingRef.current || newApplicationJobProblem(draft) !== null) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await replaceJob(newApplicationJobInput(draft));
      savingRef.current = false;
      onClose();
      onReplaced();
    } catch (reason: unknown) {
      savingRef.current = false;
      setSaving(false);
      setError(
        reason instanceof Error && reason.message.trim() !== ""
          ? reason.message
          : t`The job description could not be replaced.`,
      );
    }
  };

  return (
    <NewApplicationFormView
      purpose="replace-job"
      draft={draft}
      busy={saving}
      errorMessage={error}
      dialogRef={dialogRef}
      jobPagesAllowed={jobPagesAllowed}
      onDraftChange={setDraft}
      onSubmit={() => void save()}
      onCancel={close}
    />
  );
}
