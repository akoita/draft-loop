import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ApplicationSummaryView } from "./application-contract.js";
import type { CareerEvidenceStatus } from "./career-evidence.js";
import {
  type DisplayMode,
  type DisplayPreference,
  DisplayPreferenceProvider,
} from "./display-preference.js";
import { GettingStarted } from "./getting-started.js";
import {
  type GettingStartedInputs,
  gettingStartedSteps,
  gettingStartedView,
} from "./getting-started-model.js";

function application(overrides: Partial<ApplicationSummaryView> = {}): ApplicationSummaryView {
  return {
    id: "app-1",
    name: "Acme",
    jobSourceKind: "pasted-text",
    status: "collecting",
    isDefault: false,
    createdAt: "2026-10-08T10:00:00.000Z",
    updatedAt: "2026-10-08T10:00:00.000Z",
    runCount: 0,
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

const documents = (sourceCount: number): CareerEvidenceStatus => ({
  kind: "selected",
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  displayName: "Documents",
  sourceCount,
  blockedCount: 0,
});

const empty: GettingStartedInputs = {
  evidence: documents(0),
  legacyEvidenceSourceCount: 0,
  profile: { kind: "none" },
  applications: { status: "ready", applications: [] },
};

const guided: DisplayPreference = { mode: "guided", guideHidden: false };

function done(inputs: GettingStartedInputs): Record<string, boolean> {
  return Object.fromEntries(gettingStartedSteps(inputs).map((step) => [step.key, step.done]));
}

describe("the Getting started steps", () => {
  it("tick themselves from what the record holds", () => {
    expect(done(empty)).toEqual({
      career: false,
      profile: false,
      job: false,
      review: false,
      download: false,
    });
    expect(done({ ...empty, evidence: documents(2) }).career).toBe(true);
    expect(done({ ...empty, legacyEvidenceSourceCount: 1 }).career).toBe(true);
    expect(done({ ...empty, profile: { kind: "draft", version: 1 } }).profile).toBe(false);
    expect(done({ ...empty, profile: { kind: "reviewed", version: 1 } }).profile).toBe(true);
    const withApps = (applications: ApplicationSummaryView[]) =>
      done({ ...empty, applications: { status: "ready", applications } });
    expect(withApps([application()]).job).toBe(true);
    expect(withApps([application({ archivedAt: "2026-10-09T00:00:00.000Z" })]).job).toBe(false);
    expect(withApps([application({ jobMissing: true })]).job).toBe(false);
    expect(withApps([application({ status: "approved" })])).toMatchObject({
      review: true,
      download: false,
    });
    expect(withApps([application({ status: "approved", exportCount: 1 })]).download).toBe(true);
  });

  it("skip the profile step on a host without a profile workflow", () => {
    const keys = gettingStartedSteps({ ...empty, profile: { kind: "unsupported" } }).map(
      (step) => step.key,
    );
    expect(keys).toEqual(["career", "job", "review", "download"]);
  });

  it("follow the application worked on last, not an older finished one", () => {
    const finished = application({
      id: "g2i",
      status: "approved",
      runCount: 1,
      updatedAt: "2026-11-20T00:00:00.000Z",
    });
    const stopped = application({
      id: "dilitrust",
      name: "DiliTrust",
      status: "in-review",
      runCount: 3,
      latestRunEnded: true,
      updatedAt: "2026-11-21T00:00:00.000Z",
    });
    const steps = gettingStartedSteps({
      ...empty,
      applications: { status: "ready", applications: [finished, stopped] },
    });
    const review = steps.find((step) => step.key === "review");
    expect(review).toMatchObject({ done: false, stage: "review-ended" });
    expect(review?.application?.id).toBe("dilitrust");
    expect(steps.find((step) => step.key === "download")?.application?.id).toBe("dilitrust");
  });

  it("say whether the followed review has not started, ended or is going on", () => {
    const state = (overrides: Partial<ApplicationSummaryView>) =>
      gettingStartedSteps({
        ...empty,
        applications: { status: "ready", applications: [application(overrides)] },
      }).find((step) => step.key === "review")?.stage;
    expect(state({})).toBe("start-review");
    expect(state({ runCount: 1, status: "in-review" })).toBe("reviewing");
    expect(state({ runCount: 1, status: "in-review", latestRunEnded: true })).toBe("review-ended");
  });
});

describe("who sees the guide", () => {
  it("shows Guided people the list from the first step not done", () => {
    const view = gettingStartedView(guided, { ...empty, evidence: documents(1) });
    expect(view).toMatchObject({ kind: "guide", folded: false, position: 2 });
  });

  it("folds it once hidden, offers it on the simple view, and hides it for the rest", () => {
    expect(gettingStartedView({ mode: "guided", guideHidden: true }, empty)).toMatchObject({
      kind: "guide",
      folded: true,
    });
    expect(gettingStartedView({ mode: "standard", guideHidden: false }, empty).kind).toBe("offer");
    expect(gettingStartedView({ mode: "standard", guideHidden: true }, empty).kind).toBe("hidden");
    expect(gettingStartedView({ mode: "everything", guideHidden: false }, empty).kind).toBe(
      "hidden",
    );
    expect(gettingStartedView({ mode: null, guideHidden: false }, empty).kind).toBe("hidden");
  });

  it("waits while the record loads and says every step is done after the first download", () => {
    expect(gettingStartedView(guided, { ...empty, applications: { status: "loading" } }).kind).toBe(
      "hidden",
    );
    const finished: GettingStartedInputs = {
      evidence: documents(1),
      legacyEvidenceSourceCount: 0,
      profile: { kind: "reviewed", version: 1 },
      applications: {
        status: "ready",
        applications: [application({ status: "exported", exportCount: 1 })],
      },
    };
    expect(gettingStartedView(guided, finished).kind).toBe("complete");
    expect(gettingStartedView({ mode: "guided", guideHidden: true }, finished).kind).toBe("hidden");
    expect(gettingStartedView({ mode: "standard", guideHidden: false }, finished).kind).toBe(
      "hidden",
    );
    const html = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: guided, choose: () => undefined }}>
        <GettingStarted inputs={finished} actions={noActions} />
      </DisplayPreferenceProvider>,
    );
    expect(html).toContain("You have done every step");
    expect(html).toContain("New application");
    expect(html).toContain("Hide the guide");
  });
});

const noActions = {
  onManageEvidence: () => undefined,
  onManageProfile: () => undefined,
  onNewApplication: () => undefined,
  onOpenApplication: () => undefined,
};

function render(mode: DisplayMode | null, guideHidden = false, inputs = empty) {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode, guideHidden }, choose: () => {} }}>
      <GettingStarted inputs={inputs} actions={noActions} />
    </DisplayPreferenceProvider>,
  );
}

describe("the guide on Home", () => {
  it("lists the steps with one button on the current step", () => {
    const html = render("guided", false, { ...empty, evidence: documents(1) });
    expect(html).toContain('<h2 id="getting-started-title">Getting started</h2>');
    expect(html).toContain('<span class="meta-chip">Step 2 of 5</span>');
    expect(html).toContain("Tell us about your career");
    expect(html).toContain('aria-current="step"');
    expect(html).toContain(">Open Career profile</button>");
    expect(html).not.toContain(">Go to Career evidence</button>");
    expect(html).toContain(">Hide the guide</button>");
    expect(html.match(/button-primary/g)).toHaveLength(1);
  });

  it("folds to one line once hidden", () => {
    const html = render("guided", true);
    expect(html).toContain("Step 1 of 5: Add a CV or other documents in Career evidence");
    expect(html).toContain(">Show the guide</button>");
    expect(html).not.toContain("<ol");
  });

  it("shows the next step as one card outside the guide, with the steps one click away", () => {
    const card = render("standard");
    expect(card).toContain("next-step-card");
    expect(card).toContain("Tell us about your career");
    expect(card).toContain(">Show me the steps</button>");
    const everything = render("everything");
    expect(everything).toContain("next-step-card");
    expect(everything).not.toContain("Show me the steps");
  });

  it("names the followed application and points a stopped review to a new one", () => {
    const html = render("guided", false, {
      ...empty,
      evidence: documents(1),
      profile: { kind: "reviewed", version: 1 },
      applications: {
        status: "ready",
        applications: [
          application({ id: "g2i", status: "approved", runCount: 1 }),
          application({
            id: "dilitrust",
            name: "DiliTrust",
            status: "in-review",
            runCount: 3,
            latestRunEnded: true,
            updatedAt: "2026-11-21T00:00:00.000Z",
          }),
        ],
      },
    });
    expect(html).toContain("Step 4 of 5");
    expect(html).toContain("DiliTrust: The last review stopped before you approved a CV.");
    expect(html).toContain(">Open the application</button>");
  });

  it("names the other open applications under the step still open", () => {
    const app = (id: string, day: number, overrides: Partial<ApplicationSummaryView> = {}) =>
      application({ id, name: id, updatedAt: `2026-11-${day}T00:00:00.000Z`, ...overrides });
    const inputs = (...applications: ApplicationSummaryView[]): GettingStartedInputs => ({
      evidence: documents(1),
      legacyEvidenceSourceCount: 0,
      profile: { kind: "reviewed", version: 1 },
      applications: { status: "ready", applications },
    });
    const alone = render("guided", false, inputs(app("Followed", 25)));
    expect(alone).not.toContain("Your other applications");

    const several = render(
      "guided",
      false,
      inputs(
        app("Stopped", 21, { status: "in-review", runCount: 1, latestRunEnded: true }),
        app("Followed", 25, { status: "in-review", runCount: 1 }),
        app("Writing", 22, { status: "drafting", runCount: 1 }),
        app("Archived", 24, { archivedAt: "2026-11-24T00:00:00.000Z" }),
      ),
    );
    expect(several).toContain("Followed: Read the draft");
    expect(several).toContain(
      "Your other applications: Writing (draft being written), Stopped (review stopped).",
    );
    expect(several).not.toContain("Archived");
    // The link to the Needs you filter shows only where the host offers it and one waits.
    expect(several).not.toContain("Show the ones that need you");
    const linked = (...applications: ApplicationSummaryView[]) =>
      renderToStaticMarkup(
        <DisplayPreferenceProvider value={{ preference: guided, choose: () => {} }}>
          <GettingStarted
            inputs={inputs(...applications)}
            actions={{ ...noActions, onShowNeedsYou: () => undefined }}
          />
        </DisplayPreferenceProvider>,
      );
    expect(
      linked(app("Followed", 25), app("Stopped", 21, { runCount: 1, latestRunEnded: true })),
    ).toContain("Show the ones that need you");
    expect(
      linked(app("Followed", 25), app("Writing", 22, { status: "drafting", runCount: 1 })),
    ).not.toContain("Show the ones that need you");

    const many = render(
      "guided",
      false,
      inputs(
        app("Followed", 25, { status: "approved", runCount: 1 }),
        app("A", 24),
        app("B", 23),
        app("C", 22),
        app("D", 21),
        app("E", 20),
      ),
    );
    expect(many).toContain(
      "A (review not started), B (review not started), C (review not started), and 2 more.",
    );
    // The line sits under Download it, the step still open, not under the ticked review step.
    expect(many.indexOf("Your other applications")).toBeGreaterThan(many.indexOf("Download it"));
  });

  it("stays done when a new job follows the first download", () => {
    const inputs: GettingStartedInputs = {
      evidence: documents(1),
      legacyEvidenceSourceCount: 0,
      profile: { kind: "reviewed", version: 1 },
      applications: {
        status: "ready",
        applications: [
          application({ id: "old", status: "exported", exportCount: 1 }),
          application({ id: "new", name: "New", updatedAt: "2026-11-30T00:00:00.000Z" }),
        ],
      },
    };
    expect(gettingStartedView(guided, inputs).kind).toBe("complete");
    // A new review of the downloaded application does not reopen the guide either.
    const again = application({ status: "in-review", runCount: 2, exportCount: 1 });
    expect(
      gettingStartedView(guided, {
        ...inputs,
        applications: { status: "ready", applications: [again] },
      }).kind,
    ).toBe("complete");
    // Next for you takes the guide's place and names the new job.
    const html = render("guided", true, inputs);
    expect(html).toContain("Next for you");
    expect(html).toContain("<strong>New</strong>");
    expect(html).toContain("Start the review to get a first draft.");
  });

  it("is absent when the host keeps no preference", () => {
    expect(renderToStaticMarkup(<GettingStarted inputs={empty} actions={noActions} />)).toBe("");
  });
});
