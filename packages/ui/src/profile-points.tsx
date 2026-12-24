import type { CanonicalCandidateProfileIssueStatus } from "@draft-loop/domain";
import { t } from "@lingui/core/macro";
import { useState } from "react";
/**
 * The issues of a Career profile draft as plain issues to check (#3594), for the Guided and
 * Standard displays. Each point is a sentence with two answers instead of a status list; Show
 * everything keeps the grouped view with statuses and provenance.
 */
import type { CanonicalCandidateProfileIssueResult } from "./bridge.js";
import { profileIssueCodeLabel } from "./profile-presentation.js";

/** Open points first, so the ones that still need an answer lead. */
export function orderProfilePoints(
  issues: readonly CanonicalCandidateProfileIssueResult[],
): readonly CanonicalCandidateProfileIssueResult[] {
  return [...issues].sort(
    (left, right) => Number(left.status !== "open") - Number(right.status !== "open"),
  );
}

function answerLabel(status: CanonicalCandidateProfileIssueStatus): string {
  switch (status) {
    case "open":
      return t`To check`;
    case "acknowledged":
      return t`It's right`;
    case "resolved":
      return t`Fixed`;
  }
}

export function ProfilePointList({
  issues,
  describeMessage,
  describeFacts,
  editable,
  onIssueStatusChange,
}: {
  readonly issues: readonly CanonicalCandidateProfileIssueResult[];
  /** The point's message, made safe to show. */
  readonly describeMessage: (issue: CanonicalCandidateProfileIssueResult) => string;
  /** The facts a point refers to, in words; empty when it names none. */
  readonly describeFacts: (issue: CanonicalCandidateProfileIssueResult) => string;
  readonly editable: boolean;
  readonly onIssueStatusChange: (
    issueId: string,
    status: CanonicalCandidateProfileIssueStatus,
  ) => void;
}) {
  const open = issues.filter((issue) => issue.status === "open");
  // The order is set once, so an answered issue stays where the person answered it.
  const [order] = useState(() => orderProfilePoints(issues).map((issue) => issue.id));
  const ordered = [...issues].sort(
    (left, right) => order.indexOf(left.id) - order.indexOf(right.id),
  );
  return (
    <>
      <ul className="profile-issue-list">
        {ordered.map((issue) => {
          const facts = describeFacts(issue);
          return (
            <li className="profile-issue profile-point" key={issue.id}>
              <div className="profile-issue-heading">
                <strong>{profileIssueCodeLabel(issue.code)}</strong>
                <span className={`profile-point-answer profile-point-${issue.status}`}>
                  {answerLabel(issue.status)}
                </span>
              </div>
              <p>{describeMessage(issue)}</p>
              {facts === "" ? null : <span className="profile-issue-facts">{facts}</span>}
              <fieldset
                className="profile-point-choices"
                aria-label={t`Your answer for ${profileIssueCodeLabel(issue.code)}`}
              >
                <button
                  className="button button-outline"
                  type="button"
                  aria-pressed={issue.status === "acknowledged"}
                  disabled={!editable}
                  onClick={() => onIssueStatusChange(issue.id, "acknowledged")}
                >{t`It's right as it is`}</button>
                <button
                  className="button button-outline"
                  type="button"
                  aria-pressed={issue.status === "resolved"}
                  disabled={!editable}
                  onClick={() => onIssueStatusChange(issue.id, "resolved")}
                >{t`I fixed it`}</button>
              </fieldset>
            </li>
          );
        })}
      </ul>
      {open.length < 2 || !editable ? null : (
        <p className="profile-point-bulk">
          <span>{t`Same answer for the rest?`}</span>{" "}
          <button
            className="button button-outline"
            type="button"
            onClick={() => {
              for (const issue of open) onIssueStatusChange(issue.id, "acknowledged");
            }}
          >{t`Mark the ${open.length} left as right`}</button>
        </p>
      )}
    </>
  );
}
