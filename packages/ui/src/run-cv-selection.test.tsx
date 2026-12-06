import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createCapabilityPort, type NativeBridge } from "./bridge.js";
import { createFixtureReviewState, type ReviewScreenState } from "./model.js";
import { ReviewWorkspace } from "./review.js";
import {
  normalizeRunCvSelection,
  type RunCvSelectionItemView,
  type RunCvSelectionView,
  runCvSelectionView,
} from "./run-cv-selection.js";

// Fictional accomplishments, roles and requirements only.
const selection: RunCvSelectionView = {
  status: "selected",
  items: [
    {
      entryId: "e1",
      tier: "must-include",
      action: "Moved billing to event sourcing",
      role: "Lead engineer, Fictional Bank",
      supports: ["Event-driven architecture"],
      partlySupports: ["Team leadership"],
      reason: "Supports a critical or high requirement.",
    },
    {
      entryId: "e2",
      tier: "cut",
      action: "Organised a reading club",
      role: "",
      supports: [],
      partlySupports: [],
      reason: "Answers no requirement of this job.",
    },
  ],
  unanswered: ["Kotlin"],
};

function render(cvSelection?: RunCvSelectionView | null): string {
  const state: ReviewScreenState = {
    ...createFixtureReviewState(),
    ...(cvSelection === undefined ? {} : { cvSelection }),
  };
  return renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
}

function loadReview(value: unknown) {
  const bridge: NativeBridge = {
    capabilities: ["review.load"],
    invoke: async () => ({ ok: true, value }) as never,
  };
  return createCapabilityPort(bridge).execute({
    type: "review.load",
    input: { workspaceId: createFixtureReviewState().workspaceId },
  });
}

describe("CV selection in Run details (#3546)", () => {
  it("lists kept accomplishments by tier, the unanswered requirements and the left-out ones", () => {
    const html = render(selection);
    expect(html).toContain("Accomplishments selected");
    expect(html).toContain("Must include (1)");
    expect(html).toContain("Moved billing to event sourcing");
    expect(html).toContain("Lead engineer, Fictional Bank");
    expect(html).toContain("Event-driven architecture; Team leadership (in part)");
    expect(html).toContain("Requirements no accomplishment answers");
    expect(html).toContain("Kotlin");
    expect(html).toContain("Left out (1)");
    expect(html).not.toContain("Should include");
  });

  it("says why a run has no selection, and leaves runs without the step as before", () => {
    expect(render({ status: "none", reason: "no-ledger" })).toContain(
      "Your career profile has no accomplishment list yet.",
    );
    const before = render();
    expect(render(null)).toBe(before);
    expect(before).not.toContain("Accomplishments selected");
  });

  it("marks an ungraded reason", () => {
    const html = render({
      ...selection,
      items: [
        {
          ...selection.items[0],
          reason:
            "Partly supports a critical or high requirement. (matched by retrieval; grading was unavailable)",
        } as RunCvSelectionItemView,
      ],
    });
    expect(html).toContain("Matched by retrieval only: grading was unavailable.");
  });
});

describe("CV selection over the bridge", () => {
  it("accepts a real payload unchanged, and null or absent", async () => {
    const fixture = createFixtureReviewState();
    const state = { ...fixture, cvSelection: selection };
    await expect(loadReview(state)).resolves.toEqual({ ok: true, value: state });
    await expect(loadReview({ ...fixture, cvSelection: null })).resolves.toMatchObject({
      ok: true,
    });
  });

  it("rejects unknown keys, tiers and reasons", () => {
    expect(normalizeRunCvSelection({ ...selection, extra: 1 })).toBeUndefined();
    expect(
      normalizeRunCvSelection({
        ...selection,
        items: [{ ...selection.items[0], tier: "maybe" }],
      }),
    ).toBeUndefined();
    expect(normalizeRunCvSelection({ status: "none", reason: "bored" })).toBeUndefined();
  });

  it("resolves requirement ids to their text on the host", () => {
    const view = runCvSelectionView(
      {
        status: "selected",
        items: [
          {
            entryId: "e1",
            tier: "should-include",
            action: "Ran clusters",
            role: "",
            supports: ["r1"],
            partlySupports: [],
            reason: "Supports a medium or low requirement.",
          },
        ],
        unansweredRequirementIds: ["r2"],
      },
      new Map([["r1", "Kubernetes operations"]]),
    );
    expect(view).toEqual({
      status: "selected",
      items: [expect.objectContaining({ supports: ["Kubernetes operations"] })],
      unanswered: ["r2"],
    });
  });
});
