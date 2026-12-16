import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  maximumReviewSearchEntries,
  type ReviewAccomplishments,
  ReviewAccomplishmentsPanel,
} from "./review-accomplishments.js";

// Fictional accomplishments only.
const entry = (id: string, action: string) =>
  ({
    id,
    subjectId: "s",
    roleFactIds: [],
    action: { value: action },
    part: { value: "led" },
    skills: [],
    strength: "activity-only",
  }) as never;

const ready = (overrides: Partial<ReviewAccomplishments> = {}): ReviewAccomplishments => ({
  status: "ready",
  entries: [
    entry("e1", "Built the supervision interface for nightly batch jobs"),
    entry("e2", "Ran the on-call rota for the payments team"),
  ],
  facts: [],
  busy: false,
  correct: () => undefined,
  ...overrides,
});

const render = (line: string, accomplishments: ReviewAccomplishments) =>
  renderToStaticMarkup(
    <ReviewAccomplishmentsPanel
      line={line}
      accomplishments={accomplishments}
      onClose={() => undefined}
      onOpenProfile={() => undefined}
    />,
  );

describe("accomplishments corrected inside the review (#3869)", () => {
  it("shows the entries closest to the line with their correction controls", () => {
    const html = render("Built a supervision interface for the nightly batch jobs", ready());
    expect(html).toContain("From your career profile, closest to this line");
    expect(html).toContain("Built the supervision interface");
    expect(html).toContain("Mark as wrong");
    expect(html).not.toContain("on-call rota");
    expect(html).toContain("Leave the review and open the whole list in Career profile");
  });

  it("offers a search when no entry is worded like the line", () => {
    const html = render("Negotiated supplier contracts across three countries", ready());
    expect(html).toContain("No accomplishment in your list is worded like this line.");
    expect(html).toContain("Search your accomplishments");
    expect(html).not.toContain("Mark as wrong");
  });

  it("is read-only on a host that cannot save corrections", () => {
    const html = render(
      "Built a supervision interface for the nightly batch jobs",
      ready({ correct: undefined }),
    );
    expect(html).toContain("Built the supervision interface");
    expect(html).not.toContain("Mark as wrong");
  });

  it("says what it waits for or why it has nothing", () => {
    const empty = { entries: [], facts: [], busy: false };
    expect(render("A line", { ...empty, status: "loading" })).toContain(
      "Loading your accomplishments…",
    );
    expect(render("A line", { ...empty, status: "none" })).toContain(
      "has no accomplishment list yet",
    );
    expect(render("A line", { ...empty, status: "failed" })).toContain("could not be loaded");
  });

  it("offers an entry's wording for the CV line only when the review can edit it (#3871)", () => {
    const line = "Built a supervision interface for the nightly batch jobs";
    const label = "Use this wording in the CV line";
    expect(render(line, ready())).not.toContain(label);
    const html = renderToStaticMarkup(
      <ReviewAccomplishmentsPanel
        line={line}
        accomplishments={ready()}
        onClose={() => undefined}
        onUseWording={() => undefined}
      />,
    );
    expect(html).toContain(label);
    expect(html).toContain("You can still edit it.");
  });

  it("offers to add an entry to the CV when the panel has no line to rewrite (#3877)", () => {
    const line = "Built a supervision interface for the nightly batch jobs";
    const label = "Add this to the CV";
    expect(render(line, ready())).not.toContain(label);
    const panel = (addedEntryIds: ReadonlySet<string>) =>
      renderToStaticMarkup(
        <ReviewAccomplishmentsPanel
          line={line}
          accomplishments={ready()}
          onClose={() => undefined}
          onAddLine={() => undefined}
          addedEntryIds={addedEntryIds}
        />,
      );
    expect(panel(new Set())).toContain(label);
    expect(panel(new Set())).toContain("under the matching role");
    const added = panel(new Set(["e1"]));
    expect(added).not.toContain(label);
    expect(added).toContain("Added to the draft as your own line.");
  });

  it("shows the role the line goes under and a line the draft already has (#3890)", () => {
    const html = renderToStaticMarkup(
      <ReviewAccomplishmentsPanel
        line="Built a supervision interface for the nightly batch jobs"
        accomplishments={ready()}
        onClose={() => undefined}
        onAddLine={() => undefined}
        placesFor={() => ({
          options: [
            { afterBlockId: "a1", roleHeader: "Engineer, Sample Freight | 2018 - 2022" },
            { afterBlockId: "b2", roleHeader: "Staff Engineer, Example Ledger | 2022 - Present" },
          ],
          suggested: { afterBlockId: "b2", roleHeader: "Staff Engineer, Example Ledger" },
          matched: false,
        })}
        similarLine={() => "Built a supervision screen."}
      />,
    );
    expect(html).toContain("Put it under");
    expect(html).toContain('<option value="b2" selected="">Staff Engineer, Example Ledger');
    expect(html).toContain("No role of the draft clearly matches.");
    expect(html).toContain(
      "The draft already has a line close to this one: “Built a supervision screen.”",
    );
    expect(html).toContain("closest to what the draft leaves out");
    expect(html).not.toContain("Career profile</button>");
  });

  it("offers the next finding with accomplishments when there is one", () => {
    const label = "Next finding with accomplishments";
    expect(render("A line", ready())).not.toContain(label);
    expect(
      renderToStaticMarkup(
        <ReviewAccomplishmentsPanel
          line="A line"
          accomplishments={ready()}
          onClose={() => undefined}
          onNext={() => undefined}
        />,
      ),
    ).toContain(label);
  });

  it("keeps a search inside the review short", () => {
    expect(maximumReviewSearchEntries).toBeLessThanOrEqual(8);
  });
});
