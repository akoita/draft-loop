import { factUsageKey } from "@draft-loop/domain/fact-usage";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  CanonicalCandidateProfileFactResult,
  CanonicalCandidateProfileRecordResult,
} from "./bridge.js";
import { DisplayPreferenceProvider } from "./display-preference.js";
import { ProfileDetails } from "./profile.js";
import type { ProfileFactUsageControls } from "./profile-fact-usage.js";

const provenance = {
  storeId: "store-1",
  knowledgeBaseId: "ckb-1",
  sourceId: "source-1",
  versionId: "version-1",
  kind: "candidate-provided" as const,
};
const role: CanonicalCandidateProfileFactResult = {
  id: "fact-role",
  category: "role",
  field: "title",
  value: "Platform engineer",
  provenance: [provenance],
};
const skill: CanonicalCandidateProfileFactResult = {
  id: "fact-skill",
  category: "skill",
  field: "language",
  value: "TypeScript",
  provenance: [provenance],
};

function record(): CanonicalCandidateProfileRecordResult {
  return {
    workspaceId: "workspace-1",
    profileId: "profile-1",
    version: 1,
    parentVersion: null,
    status: "draft",
    createdAt: "2026-11-06T10:00:00.000Z",
    updatedAt: "2026-11-06T10:00:00.000Z",
    reviewedAt: null,
    checksum: "a".repeat(64),
    facts: [role, skill],
    issues: [],
  };
}

function details(usage?: ProfileFactUsageControls) {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
      <ProfileDetails
        record={record()}
        draftFacts={[role, skill]}
        draftIssues={[]}
        editable
        busy={false}
        usage={usage}
        onFactValueChange={() => undefined}
        onRemoveFact={() => undefined}
        onIssueStatusChange={() => undefined}
        onSave={() => undefined}
        onFinish={() => undefined}
      />
    </DisplayPreferenceProvider>,
  );
}

describe("usage level on the career profile", () => {
  it("shows no usage controls on a host without them", () => {
    expect(details()).not.toContain("Usage for");
  });

  it("shows each fact's and section's level beside the facts, and says it is not sensitivity", () => {
    const html = details({
      view: { sections: { skill: "interview-only" }, facts: { [factUsageKey(role)]: "never-say" } },
      pending: false,
      change: () => undefined,
    });
    expect(html).toContain("separate from sensitivity");
    expect(html).toContain('aria-label="Usage for Title"');
    expect(html).toMatch(/<option value="never-say" selected="">Never say<\/option>/u);
    expect(html).toContain("Like section (Interview only)");
    expect(html).toContain('aria-label="Usage for Skill section"');
    expect(html).toContain("profile-usage-never-say");
  });
});
