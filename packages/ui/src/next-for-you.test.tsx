import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ApplicationSummaryView } from "./application-contract.js";
import { type DisplayMode, DisplayPreferenceProvider } from "./display-preference.js";
import { GettingStarted } from "./getting-started.js";
import { nextForYouView } from "./next-for-you-model.js";

function application(
  name: string,
  day: number,
  overrides: Partial<ApplicationSummaryView> = {},
): ApplicationSummaryView {
  return {
    id: name,
    name,
    jobSourceKind: "pasted-text",
    status: "in-review",
    isDefault: false,
    createdAt: "2026-10-08T10:00:00.000Z",
    updatedAt: `2026-11-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    runCount: 1,
    briefCount: 0,
    exportCount: 0,
    latestRunId: null,
    archivedAt: null,
    modelProfiles: null,
    nameChosen: true,
    suggestedName: null,
    ...overrides,
  };
}

const downloaded = application("Downloaded", 1, { status: "exported", exportCount: 1 });
const inputs = (...applications: ApplicationSummaryView[]) => ({
  evidence: {
    kind: "selected" as const,
    storeId: "store-1",
    knowledgeBaseId: "kb-1",
    displayName: "Documents",
    sourceCount: 1,
    blockedCount: 0,
  },
  legacyEvidenceSourceCount: 0,
  profile: { kind: "reviewed" as const, version: 1 },
  applications: { status: "ready" as const, applications },
});

function render(mode: DisplayMode | null, applications: ApplicationSummaryView[], link = true) {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode, guideHidden: false }, choose() {} }}>
      <GettingStarted
        inputs={inputs(...applications)}
        actions={{
          onManageEvidence: () => undefined,
          onManageProfile: () => undefined,
          onOpenApplication: () => undefined,
          ...(link ? { onShowNeedsYou: () => undefined } : {}),
        }}
      />
    </DisplayPreferenceProvider>,
  );
}

describe("Next for you", () => {
  const guided = { mode: "guided", guideHidden: false } as const;

  it("waits for the first download, and shows only while an application waits", () => {
    const waiting = application("Waiting", 5);
    expect(nextForYouView(guided, inputs(waiting)).kind).toBe("hidden");
    expect(nextForYouView(guided, inputs(downloaded)).kind).toBe("hidden");
    expect(nextForYouView(guided, { applications: { status: "loading" } }).kind).toBe("hidden");
    expect(nextForYouView(guided, inputs(downloaded, waiting)).kind).toBe("strip");
    // The first journey still shows its guide, not the strip.
    expect(render("guided", [waiting])).not.toContain("Next for you");
    expect(render("guided", [downloaded])).toContain("You have done every step");
  });

  it("lists three applications at most, most recent first, and counts the rest", () => {
    const view = nextForYouView(
      guided,
      inputs(
        downloaded,
        application("Oldest", 2),
        application("Stopped", 6, { latestRunEnded: true }),
        application("Approved", 5, { status: "approved" }),
        application("New", 4, { status: "collecting", runCount: 0 }),
        application("Writing", 7, { status: "drafting" }),
        application("Archived", 8, { archivedAt: "2026-11-08T00:00:00.000Z" }),
      ),
    );
    expect(view).toMatchObject({ kind: "strip", waiting: 4, writing: 1, downloaded: 1 });
    expect(view.kind === "strip" && view.rows.map((row) => row.application.name)).toEqual([
      "Stopped",
      "Approved",
      "New",
    ]);
    expect(view.kind === "strip" && view.rows.map((row) => row.stage)).toEqual([
      "review-ended",
      "export",
      "start-review",
    ]);
  });

  it("shows each row with its card's chip, the shared sentence and one way in", () => {
    const html = render("guided", [
      downloaded,
      application("Globex", 6, { latestRunEnded: true }),
      application("Initech", 5, { status: "approved" }),
      application("Writing", 7, { status: "drafting" }),
    ]);
    expect(html).toContain("Next for you");
    expect(html).toContain("2 applications");
    expect(html).toContain("Stopped</span>");
    expect(html).toContain("The last review stopped before you approved a CV.");
    expect(html).toContain("The CV is approved. Pick a template and export it.");
    expect(html.indexOf("Globex")).toBeLessThan(html.indexOf("Initech"));
    expect(html).toContain('aria-label="Open Globex"');
    expect(html).toContain("Show all in Applications");
    expect(html).toContain("Not listed, nothing to do there: 1 draft being written, 1 downloaded.");
    expect(html).not.toContain("You have done every step");
  });

  it("shows on the simple view and before a choice, and never in Show everything", () => {
    const applications = [downloaded, application("Globex", 6)];
    expect(render("standard", applications)).toContain("Next for you");
    expect(render(null, applications)).toContain("Next for you");
    expect(render("everything", applications)).not.toContain("Next for you");
    expect(render("guided", applications, false)).not.toContain("Show all in Applications");
  });
});
