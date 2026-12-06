import { t } from "@lingui/core/macro";
import { useState } from "react";

import type { BrowserNoticesState } from "./browser-notices.js";

/**
 * Browser notifications for what an agent or the service did (#3561), in Settings → Agents. Like
 * the approval email, the row says the state in words and its button names what it does. Turning
 * it on asks the browser's permission; a browser that blocks the site says where to allow it.
 */
export interface BrowserNoticesSettingProps {
  readonly state: BrowserNoticesState;
  readonly onSet: (enabled: boolean) => Promise<BrowserNoticesState>;
}

export function BrowserNoticesSetting({ state, onSet }: BrowserNoticesSettingProps) {
  const [saving, setSaving] = useState(false);
  if (state === "unsupported") return null;
  const on = state === "on";

  async function save(next: boolean) {
    setSaving(true);
    await onSet(next);
    setSaving(false);
  }

  return (
    <div className="work-journal-intake">
      <div>
        <p className="work-journal-intake-title">
          <span className={on ? "state-pill" : "status-tag"}>{on ? t`On` : t`Off`}</span>{" "}
          {t`Browser notifications in the background`}
        </p>
        <p className="muted">
          {on
            ? t`When this tab is in the background, this browser shows a notification when an agent starts or changes a run, or a run waits for you. Kept in this browser only.`
            : state === "blocked"
              ? t`This browser blocks notifications from Redakloop. Allow them in the browser's site settings, then turn this on.`
              : t`Turn it on to get a browser notification when this tab is in the background and an agent starts or changes a run, or a run waits for you. Kept in this browser only.`}
        </p>
      </div>
      {on ? (
        <button
          type="button"
          className="button button-outline"
          disabled={saving}
          onClick={() => void save(false)}
        >
          {t`Stop these notifications`}
        </button>
      ) : (
        <button
          type="button"
          className="button button-primary"
          disabled={saving || state === "blocked"}
          onClick={() => void save(true)}
        >
          {t`Notify me`}
        </button>
      )}
    </div>
  );
}
