import { t } from "@lingui/core/macro";
import { useState } from "react";

/**
 * Whether agents may add notes about work without a pull request (#3458), in Settings → Agents,
 * below "Notes from agents": a diagnosed cause, a setup or a decision the agent checked. On by
 * default. Off, the server refuses those notes and still accepts notes about shipped work; notes
 * already waiting stay for review, so neither direction asks first.
 */
export interface WorkWithoutPullRequestSettingProps {
  /** Whether such notes are accepted; undefined until read. */
  readonly accepted: boolean | undefined;
  /** Resolves with a problem to show, or undefined once saved. */
  readonly onSet: (accepted: boolean) => Promise<string | undefined>;
}

export function WorkWithoutPullRequestSetting({
  accepted,
  onSet,
}: WorkWithoutPullRequestSettingProps) {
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
          {accepted === undefined ? null : (
            <span className={accepted ? "state-pill" : "status-tag"}>
              {accepted ? t`On` : t`Off`}
            </span>
          )}{" "}
          {t`Notes about work without a pull request`}
        </p>
        <p className="muted">
          {accepted === true
            ? t`Agents can also note work that never became a pull request, such as a cause they diagnosed or a setup they checked with you. Each note says how it was verified.`
            : t`Agents can note only work that shipped through a pull request. Turn this on to also get notes about causes diagnosed, setups and decisions, each with how it was verified.`}
        </p>
        {problem === undefined ? null : (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      {accepted === true ? (
        <button
          type="button"
          className="button button-outline"
          disabled={saving}
          onClick={() => void save(false)}
        >
          {t`Only shipped work`}
        </button>
      ) : (
        <button
          type="button"
          className="button button-primary"
          disabled={accepted === undefined || saving}
          onClick={() => void save(true)}
        >
          {t`Accept these notes`}
        </button>
      )}
    </div>
  );
}
