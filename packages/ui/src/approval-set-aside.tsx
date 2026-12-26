import { plural, t } from "@lingui/core/macro";
import { type JSX, useEffect, useRef } from "react";
import type { ApprovalSetAside } from "./approval-set-aside-model.js";

export const approvalSetAsideFormId = "approval-set-aside-form";

/** The findings approval sets aside, each with its decision and reason (#3389). */
export function ApprovalSetAsideSummary({
  summary,
}: {
  readonly summary: ApprovalSetAside;
}): JSX.Element {
  const count = summary.findings.length;
  return (
    <div className="set-aside-summary">
      <p className="set-aside-heading">
        {plural(count, {
          one: "You set aside # finding about content missing from the version the reviewer checked:",
          other:
            "You set aside # findings about content missing from the version the reviewer checked:",
        })}
      </p>
      <ul className="set-aside-list">
        {summary.findings.map((finding) => (
          <li key={finding.id}>
            <span className="set-aside-title">{finding.title}</span>
            <span className="set-aside-decision">
              {finding.decision === "rejected" ? t`You rejected it.` : t`You overrode it.`}{" "}
              {finding.reason === null
                ? t`No reason was recorded.`
                : t`Your reason: ${finding.reason}`}
            </span>
            {finding.evidence.map(({ sourcePath, locator }) => (
              <span className="set-aside-evidence" key={`${sourcePath}-${locator}`}>
                {t`Evidence:`} <strong>{sourcePath}</strong> · {locator}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {summary.otherBlockingCount === 0 ? null : (
        <p className="set-aside-other">
          {plural(summary.otherBlockingCount, {
            one: "# other blocking finding is not listed here. It is in the findings list.",
            other: "# other blocking findings are not listed here. They are in the findings list.",
          })}
        </p>
      )}
      <p className="set-aside-consequence">
        {summary.draftEdited
          ? t`You changed the CV after that check, so it may already include this. If you approve, your edits are checked again and your decisions are recorded with your version.`
          : t`The CV has not changed since that check. If you approve, it is recorded as approved as it is, with your decisions, and can be exported.`}
      </p>
    </div>
  );
}

export interface ApprovalSetAsideConfirmation {
  readonly summary: ApprovalSetAside;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly disabled: boolean;
  readonly onConfirm: () => void;
}

/** The one confirmation step before approving a draft that is not ready (#3389). */
export function ApprovalSetAsideConfirm({
  confirmation,
}: {
  readonly confirmation: ApprovalSetAsideConfirmation;
}): JSX.Element {
  const section = useRef<HTMLElement | null>(null);
  // The step opens from a button or from Alt+A: focus moves to it so it is read out.
  useEffect(() => {
    section.current?.focus();
  }, []);
  return (
    <section
      className="override-editor footer-override"
      id={approvalSetAsideFormId}
      ref={section}
      tabIndex={-1}
      aria-label={t`Check what approving sets aside`}
    >
      <p className="set-aside-clear">{t`Nothing blocks approval.`}</p>
      <ApprovalSetAsideSummary summary={confirmation.summary} />
      <div className="override-editor-actions">
        <button
          className="button button-quiet"
          type="button"
          onClick={() => confirmation.onOpenChange(false)}
        >{t`Back to review`}</button>
        <button
          className="button button-primary"
          type="button"
          disabled={confirmation.disabled}
          onClick={confirmation.onConfirm}
        >
          {confirmation.summary.draftEdited ? t`Approve with my edits` : t`Approve as it is`}
        </button>
      </div>
    </section>
  );
}
