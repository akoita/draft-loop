import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsentPanel } from "./consent.js";
import type { Consents } from "./consent-model.js";
import { EarlierVersions, FileChecksPanel, type FileGroup } from "./evidence-panels.js";
import { ScreeningNote } from "./screening.js";
import { ReleaseAccess } from "./screening-access.js";
import { type ScreeningStatus, sourceStatus } from "./screening-model.js";
import { unusedClient } from "./shared.test-support.js";
import { syntheticConsents } from "./test-fixtures.js";

const source = (id: string, displayName: string): ApiSchemas["KnowledgeSource"] => ({
  id,
  knowledgeBaseId: "kb-1",
  displayName,
  kind: "file",
  versionId: `${id}-version`,
  mediaType: "text/markdown",
  sizeBytes: 2048,
  checksum: "0".repeat(64),
  createdAt: "2026-10-23T00:00:00.000Z",
});

const groups: readonly FileGroup[] = [
  {
    base: {
      id: "kb-1",
      displayName: "Sample career facts",
      description: "",
      state: "active",
      createdAt: "2026-10-23T00:00:00.000Z",
      archivedAt: null,
    },
    sources: [source("s1", "sample-career-facts.md"), source("s2", "sample-notes.md")],
  },
];

const statuses: readonly ScreeningStatus[] = [
  {
    kind: "knowledge-source-version",
    knowledgeBaseId: "kb-1",
    sourceId: "s1",
    sourceVersionId: "s1-version",
    resultId: "result-1",
    verdict: "clear",
    signals: [],
    quarantined: false,
  },
  {
    kind: "knowledge-source-version",
    knowledgeBaseId: "kb-1",
    sourceId: "s2",
    sourceVersionId: "s2-version",
    resultId: "result-2",
    verdict: "flagged",
    signals: ["hidden-text"],
    quarantined: true,
  },
];

function fileChecks(canRelease: boolean) {
  return renderToStaticMarkup(
    <ReleaseAccess.Provider value={canRelease}>
      <FileChecksPanel
        groups={groups}
        details={(item) => (
          <ScreeningNote
            client={unusedClient}
            status={sourceStatus(statuses, item)}
            subject={item.displayName}
            onReleased={() => {}}
          />
        )}
      />
    </ReleaseAccess.Provider>,
  );
}

describe("storage permission on the Career evidence page", () => {
  it("reads as one line once granted, and keeps the withdrawal", () => {
    const html = renderToStaticMarkup(
      <ConsentPanel
        kind="material-storage"
        consents={syntheticConsents}
        providers={["anthropic", "openai"]}
        messages={[]}
        busy={false}
        compact
        onGrant={() => {}}
        onWithdraw={() => {}}
        locale="en-GB"
      />,
    );

    expect(html).toContain("Permission to store this material");
    expect(html).toContain("Granted on");
    expect(html).toContain("Withdraw consent");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("Redakloop stores the CVs");
  });

  it("asks with the form while no permission is recorded", () => {
    const none: Consents = {
      current: { "material-storage": null, "provider-transmission": null },
      history: [],
    };
    const html = renderToStaticMarkup(
      <ConsentPanel
        kind="material-storage"
        consents={none}
        providers={["anthropic", "openai"]}
        messages={[]}
        busy={false}
        compact
        onGrant={() => {}}
        onWithdraw={() => {}}
      />,
    );

    expect(html).toContain("Permission to store this material");
    expect(html).toContain("Record consent");
  });
});

describe("file checks on the Career evidence page", () => {
  it("shows when each file was added, and tags the career interview's files", () => {
    const html = renderToStaticMarkup(
      <FileChecksPanel
        groups={[
          {
            base: groups[0]!.base,
            sources: [
              source("s1", "sample-career-facts.md"),
              source("s3", "career-interview-cis_example-1.md"),
            ],
          },
        ]}
        details={() => null}
        actions={(item) => <button type="button">Download {item.displayName}</button>}
      />,
    );

    expect(html).toMatch(/Uploaded 23 Oct 2026, \d\d:\d\d · 2 KB/u);
    expect(html).toMatch(/Created 23 Oct 2026, \d\d:\d\d · 2 KB/u);
    expect(html.match(/From career interview/gu)).toHaveLength(1);
    expect(html).toContain("Download sample-career-facts.md");
  });

  it("folds the versions a newer file replaced, each with its download", () => {
    const current = source("s1", "sample-career-facts.md");
    const render = (item: typeof current) =>
      renderToStaticMarkup(<EarlierVersions client={unusedClient} source={item} />);

    expect(render(current)).toBe("");
    const html = render({
      ...current,
      previousVersions: [
        { versionId: "v1", sizeBytes: 1024, createdAt: "2026-10-20T00:00:00.000Z" },
      ],
    });
    expect(html).toContain("Earlier versions (1)");
    expect(html).toMatch(/Uploaded 20 Oct 2026, \d\d:\d\d · 1 KB/u);
    expect(html).toContain("Download");
  });

  it("counts each group's files and makes its list a named, focusable scroll region", () => {
    const html = fileChecks(false);
    expect(html).toContain('id="file-group-kb-1"');
    expect(html).toMatch(/·\s*(<!-- -->)?2 files/u);
    expect(html).toContain('aria-labelledby="file-group-kb-1"');
    expect(html).toMatch(/<ul class="sources evidence-files"[^>]*tabindex="0"/u);
  });

  it("lists each file with its screening chip", () => {
    const html = fileChecks(false);

    expect(html).toContain("Your documents");
    expect(html).toContain("sample-career-facts.md");
    expect(html).toContain("Screened: clear");
    expect(html).toContain("sample-notes.md");
    expect(html).toContain("Quarantined: flagged");
    expect(html).not.toContain("Release sample-notes.md");
  });

  it("offers the release control for a quarantined file to those who may release", () => {
    const html = fileChecks(true);

    expect(html).toContain("Release sample-notes.md");
    expect(html).not.toContain("Release sample-career-facts.md");
  });

  it("says when the selected bases have no files, and while reading", () => {
    const empty = renderToStaticMarkup(<FileChecksPanel groups={[]} details={() => null} />);
    expect(empty).toContain("No files in the selected knowledge bases yet.");

    const reading = renderToStaticMarkup(
      <FileChecksPanel groups={undefined} details={() => null} />,
    );
    expect(reading).toContain("Reading your files");
  });
});
