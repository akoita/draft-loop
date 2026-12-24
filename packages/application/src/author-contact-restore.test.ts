import { emptyFactUsageSettings, factUsageKey } from "@draft-loop/domain/fact-usage";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { contactRestoredFindings, restoreMissingContact } from "./author-contact-restore.js";
import { isAppWrittenBlock } from "./author-revision-base.js";
import { sectionFactsOf } from "./author-section-restore.js";

// Fictional contact details only.
const fact = (id: string, category: string, field: string, value: string) => ({
  id,
  category,
  field,
  value,
  provenance: [
    { sourceId: "source-1", versionId: "version-1", kind: "candidate-provided", quote: value },
  ],
});
const profile = [
  fact("c1", "contact", "postal address", "12 rue Exemple, 69001 Lyon"),
  fact("c2", "contact", "email", "mira.solberg@example.test"),
  fact("c3", "contact", "phone", "+33 6 00 00 00 00"),
  fact("l1", "approved-link", "repository", "github.com/msolberg/harbour"),
  fact("l2", "approved-link", "blog", "https://blog.example.test/@mira"),
  fact("l3", "approved-link", "github", "github.com/msolberg"),
  fact("l4", "approved-link", "linkedin", "linkedin.com/in/mira-solberg"),
] as never;
const facts = sectionFactsOf(profile, emptyFactUsageSettings);

const cv = (header: string, kind = "header") =>
  ({
    id: "artifact-1",
    sections: [
      {
        id: "header",
        kind,
        title: "Header",
        order: 0,
        blocks: [{ id: "h1", type: "paragraph", text: header, claimIds: [] }],
      },
    ],
    claims: [],
  }) as unknown as DraftArtifact;
const added = (artifact: DraftArtifact) =>
  artifact.sections[0]?.blocks.slice(1).map(({ text }) => text);

describe("contact details the header lacks (#4054)", () => {
  it("adds the missing details on one cited line, without the postal address", () => {
    const { artifact, restored } = restoreMissingContact(cv("Mira Solberg | Lyon, France"), facts);
    expect(restored).toBe(true);
    expect(added(artifact)).toEqual([
      "mira.solberg@example.test | +33 6 00 00 00 00 | linkedin.com/in/mira-solberg | github.com/msolberg",
    ]);
    const claim = artifact.claims[0];
    expect(claim?.evidence.map(({ excerpt }) => excerpt)).toContain("mira.solberg@example.test");
    expect(claim).toMatchObject({ sectionId: "header", substantive: true, status: "unverified" });
    expect(isAppWrittenBlock(claim?.blockId ?? "")).toBe(true);
  });

  it("adds only what the header lacks", () => {
    const { artifact } = restoreMissingContact(
      cv("Mira Solberg | mira@example.test | github.com/msolberg"),
      facts,
    );
    expect(added(artifact)).toEqual(["+33 6 00 00 00 00 | linkedin.com/in/mira-solberg"]);
  });

  it("leaves a header that holds an email and a phone alone", () => {
    const draft = cv("Mira Solberg | mira@example.test | 06 00 00 00 00");
    expect(restoreMissingContact(draft, facts)).toEqual({ artifact: draft, restored: false });
  });

  it("adds nothing without a header, or for a detail the candidate gave instructions on", () => {
    expect(restoreMissingContact(cv("Dear team", "opening"), facts).restored).toBe(false);
    const { artifact } = restoreMissingContact(
      cv("Mira Solberg"),
      facts,
      "Do not put my phone number on the CV.",
    );
    expect(added(artifact)?.[0]).not.toContain("+33");
    expect(added(artifact)?.[0]).toContain("mira.solberg@example.test");
  });

  it("respects a detail the candidate marked never to say", () => {
    const usage = {
      ...emptyFactUsageSettings,
      facts: {
        [factUsageKey({ category: "contact", field: "phone", value: "+33 6 00 00 00 00" })]:
          "never-say",
      },
    } as never;
    const { artifact } = restoreMissingContact(cv("Mira"), sectionFactsOf(profile, usage));
    expect(added(artifact)?.[0]).not.toContain("+33");
  });

  it("warns without repeating the details", () => {
    expect(contactRestoredFindings(false)).toEqual([]);
    expect(contactRestoredFindings(true)[0]?.message).not.toMatch(/@|\d/u);
  });
});
