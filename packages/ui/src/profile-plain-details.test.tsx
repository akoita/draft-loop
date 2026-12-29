import { factUsageKey } from "@draft-loop/domain/fact-usage";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  CanonicalCandidateProfileFactResult,
  CanonicalCandidateProfileIssueResult,
  CanonicalCandidateProfileRecordResult,
} from "./bridge.js";
import type { ProfileFactUsageControls } from "./profile-fact-usage.js";
import { ProfileFinishBox } from "./profile-finish-box.js";
import { PlainProfileDetails } from "./profile-plain-details.js";
import { ProfilePointList } from "./profile-points.js";
import { omittedCategory } from "./profile-presentation.js";
import { projectProfileFinish } from "./profile-review-finish.js";
import { provenance } from "./shared.test-support.js";

const noop = () => undefined;
const statement: CanonicalCandidateProfileFactResult = {
  id: "fact-statement",
  category: "achievement",
  field: "statement",
  value: "Cut the nightly run from four hours to forty minutes.",
  provenance: [provenance],
};
const role: CanonicalCandidateProfileFactResult = {
  id: "fact-role",
  category: "role",
  field: "jobTitle",
  value: "Platform engineer",
  provenance: [provenance, { ...provenance, sourceId: "source-2" }],
};
const omission: CanonicalCandidateProfileIssueResult = {
  id: "issue-omission",
  code: "omission",
  severity: "warning",
  status: "open",
  message: "No certification fact was extracted; candidate review is required.",
  factIds: [],
  sourceRefs: [],
};
const facts = [statement, role];
const record = {
  schemaVersion: 1,
  workspaceId: "workspace-1",
  profileId: "profile-1",
  version: 1,
  parentVersion: null,
  status: "draft",
  facts,
  issues: [omission],
} as unknown as CanonicalCandidateProfileRecordResult;

function render(overrides: Partial<Parameters<typeof PlainProfileDetails>[0]> = {}): string {
  return renderToStaticMarkup(
    <PlainProfileDetails
      record={record}
      draftFacts={record.facts}
      draftIssues={record.issues}
      editable
      busy={false}
      onFactValueChange={noop}
      onRemoveFact={noop}
      onIssueStatusChange={noop}
      onSave={noop}
      onFinish={noop}
      {...overrides}
    />,
  );
}

describe("the plain Career profile list", () => {
  it("says which facts a repository or an approved note added", () => {
    const from = (id: string) => render({ draftFacts: [{ ...statement, id }] });
    expect(from("fact-repository-ab12")).toContain("From your code repository");
    expect(from("fact-note-ab12")).toContain("From a note you approved");
    expect(from("fact-statement")).not.toContain("fact-row-meta");
  });

  it("reads each fact as text with one Edit, under headings in the reader's words", () => {
    const html = render();
    expect(html).toContain("<h3>Achievements</h3>");
    expect(html).toContain("<h3>Roles</h3>");
    expect(html).toContain(statement.value);
    expect(html.match(/aria-expanded="false"/gu)).toHaveLength(2);
    expect(html).not.toContain("<textarea");
    // "Statement" says nothing beside a sentence, and one source is the rule.
    expect(html).not.toContain("Statement");
    expect(html).not.toContain("1 source");
    expect(html).toContain("<span>Job title</span><span>2 sources</span>");
    // No store, base or version ids on the simple displays.
    expect(html).not.toContain("ckb-1");
  });

  it("counts the facts and the issues to check, and lists unused facts once there are some", () => {
    const html = render();
    expect(html).toMatch(/aria-pressed="true">All facts <span[^>]*>2<\/span>/u);
    expect(html).toMatch(/aria-pressed="false">To check <span[^>]*>1<\/span>/u);
    expect(html).not.toContain("Never say");

    const usage: ProfileFactUsageControls = {
      view: { sections: {}, facts: { [factUsageKey(role)]: "never-say" } },
      pending: false,
      change: noop,
    };
    expect(render({ usage })).toMatch(/aria-pressed="false">Never say <span[^>]*>1<\/span>/u);
    expect(render({ draftIssues: [{ ...omission, status: "acknowledged" }] })).toContain("Checked");
  });

  it("offers to save only while something changed", () => {
    expect(render()).not.toContain("Save for later");
    const changed = render({ draftFacts: [role] });
    expect(changed).toContain("Your changes are not saved yet.");
    expect(changed).toContain("Save for later</button>");
    expect(changed).toContain("Finish review</button>");
  });

  it("folds the groups of a large profile", () => {
    const many = Array.from({ length: 41 }, (_, index) => ({ ...statement, id: `fact-${index}` }));
    expect(render({ draftFacts: many })).toMatch(
      /<details class="fact-group" id="[^"]+"><summary>/u,
    );
    expect(render()).toMatch(/<details class="fact-group" id="[^"]+" open="">/u);
  });

  it("says only why a failed generation has nothing to review", () => {
    const html = render({ failureRecorded: true });
    expect(html).toContain("records a failed generation");
    expect(html).not.toContain("plain-profile");
  });
});

describe("the issues of a plain profile", () => {
  it("names the category an omission is about, and nothing for another issue", () => {
    expect(omittedCategory(omission)).toBe("certification");
    expect(omittedCategory({ ...omission, code: "duplicate" })).toBeNull();
    expect(omittedCategory({ ...omission, message: "Something else is missing." })).toBeNull();
  });

  it("asks each issue with two answers, open ones first", () => {
    const answered = { ...omission, id: "answered", status: "acknowledged" as const };
    const html = renderToStaticMarkup(
      <ProfilePointList
        issues={[answered, omission, { ...omission, id: "second" }]}
        describeMessage={(issue) => issue.message}
        describeFacts={() => ""}
        editable
        onIssueStatusChange={noop}
      />,
    );
    expect(html).toContain(">It&#x27;s right as it is</button>");
    expect(html).toContain(">I fixed it</button>");
    expect(html).toContain(">Mark the 2 left as right</button>");
    expect(html.indexOf("To check")).toBeLessThan(html.indexOf(">It&#x27;s right</span>"));
  });

  it("finishes with the open issues kept, and says how many were checked", () => {
    const html = renderToStaticMarkup(
      <ProfileFinishBox
        finish={projectProfileFinish({
          record,
          draftFacts: record.facts,
          draftIssues: record.issues,
          editable: true,
          keepOpenPoints: true,
          listsAccomplishments: false,
        })}
        busy={false}
        issueCount={1}
        onFinish={noop}
        onShowPoints={noop}
      />,
    );
    expect(html).toContain("1 issue found in your files will be kept as they are.");
    expect(html).toContain("0 of 1 checked");
    expect(html).toContain(">Look at the issues</button>");
    expect(html).toMatch(/<button[^>]*button-primary[^>]*>Finish review<\/button>/u);
  });
});
