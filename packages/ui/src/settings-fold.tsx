import { t } from "@lingui/core/macro";
import { type ReactNode, useEffect } from "react";

import { useDisplayFold } from "./display-fold.js";

/** One setting named on a fold line, with whether it is on. Undefined while it is read. */
export interface SettingsFoldState {
  readonly label: string;
  readonly on: boolean | undefined;
}

/**
 * The On/Off pills on a folded settings line (#3633), so a folded setting never hides what it
 * does. A setting not yet read, or one the host does not offer, is left out.
 */
export function SettingsFoldStates({ states }: { readonly states: readonly SettingsFoldState[] }) {
  const shown = states.filter((state) => state.on !== undefined);
  if (shown.length === 0) return null;
  return (
    <span className="settings-fold-states">
      {shown.map((state) => (
        <span key={state.label} className="settings-fold-state">
          <span className={state.on === true ? "state-pill" : "status-tag"}>
            {state.on === true ? t`On` : t`Off`}
          </span>{" "}
          {state.label}
        </span>
      ))}
    </span>
  );
}

/**
 * A folded group of settings in Home's Settings panel (#3633): one line with its title and what
 * is on, the settings inside. It follows the Display choice like every `DisplayFold`, and `open`
 * opens it, for example when a link names the section.
 */
export function SettingsFold({
  id,
  className,
  title,
  summary,
  open = false,
  children,
}: {
  readonly id?: string;
  readonly className?: string;
  readonly title: string;
  /** What is on, shown beside the title while folded and open. */
  readonly summary?: ReactNode;
  readonly open?: boolean;
  readonly children: ReactNode;
}) {
  const [shown, setShown] = useDisplayFold();
  useEffect(() => {
    if (open) setShown(true);
  }, [open, setShown]);
  return (
    <details
      id={id}
      className={className === undefined ? "settings-fold" : `settings-fold ${className}`}
      open={shown}
      onToggle={(event) => setShown(event.currentTarget.open)}
    >
      <summary>
        <span className="settings-fold-title">{title}</span>
        {summary}
      </summary>
      <div className="settings-fold-body">{children}</div>
    </details>
  );
}
