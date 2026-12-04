import { t } from "@lingui/core/macro";
import { useState } from "react";

/**
 * Whether the member gets an email when a run waits for approval (#3409), in Settings → Agents:
 * a run started from an assistant should not wait unseen. Like the work journal switch, the row
 * says the state in words and its button names what it does. Neither direction asks first: the
 * email carries no material and turning it off only stops future emails.
 */
export interface ApprovalEmailSettingProps {
  /** Whether the email is on; undefined until read. */
  readonly enabled: boolean | undefined;
  /** Resolves with a problem to show, or undefined once saved. */
  readonly onSet: (enabled: boolean) => Promise<string | undefined>;
}

export function ApprovalEmailSetting({ enabled, onSet }: ApprovalEmailSettingProps) {
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  async function save(next: boolean) {
    setSaving(true);
    setProblem(await onSet(next));
    setSaving(false);
  }

  return (
    <div className="work-journal-intake">
      <div>
        <p className="work-journal-intake-title">
          {enabled === undefined ? null : (
            <span className={enabled ? "state-pill" : "status-tag"}>
              {enabled ? t`On` : t`Off`}
            </span>
          )}{" "}
          {t`Email when a run waits for approval`}
        </p>
        <p className="muted">
          {enabled === true
            ? t`You get one email each time a CV run reaches the approval step, with a link to Redakloop and nothing from your documents.`
            : t`Turn it on to get one email each time a CV run reaches the approval step, such as a run your assistant started. It holds a link, nothing from your documents.`}
        </p>
        {problem === undefined ? null : (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      {enabled === true ? (
        <button
          type="button"
          className="button button-outline"
          disabled={saving}
          onClick={() => void save(false)}
        >
          {t`Stop these emails`}
        </button>
      ) : (
        <button
          type="button"
          className="button button-primary"
          disabled={enabled === undefined || saving}
          onClick={() => void save(true)}
        >
          {t`Email me`}
        </button>
      )}
    </div>
  );
}
