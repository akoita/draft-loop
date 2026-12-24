import { t } from "@lingui/core/macro";
import type { ReactNode } from "react";

export interface SetupOptionProps {
  /** What the row sets, such as "Language". */
  readonly label: string;
  /** What is set now, in words, so the closed row already answers the question. */
  readonly value: string;
  /** The row only shows details, so its hint says View instead of Change. */
  readonly viewOnly?: boolean;
  readonly children: ReactNode;
}

/**
 * One line of an application's options: what it sets, what is set now, and the control folded
 * under it. Every option has a value already, so none has to be opened before a CV is written.
 */
export function SetupOption({ label, value, viewOnly = false, children }: SetupOptionProps) {
  return (
    <details className="setup-option">
      <summary>
        <span className="setup-option-text">
          <span className="setup-option-label">{label}</span>{" "}
          <span className="setup-option-value">{value}</span>
        </span>
        <span className="setup-option-hint">{viewOnly ? t`View` : t`Change`}</span>
      </summary>
      <div className="setup-option-body">{children}</div>
    </details>
  );
}
