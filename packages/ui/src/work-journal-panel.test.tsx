import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  type WorkJournalApproved,
  type WorkJournalReviewNote,
  workJournalEditDraft,
  workJournalEditedContent,
  workJournalOutcome,
  workJournalPeriod,
  workJournalProvenance,
  workJournalRefusal,
  workJournalReviewItems,
  workJournalScreening,
} from "./work-journal-model.js";
import { WorkJournalPanel, type WorkJournalPanelProps } from "./work-journal-panel.js";

// Fictional projects and links only.
function note(id: string, overrides: Partial<WorkJournalReviewNote> = {}): WorkJournalReviewNote {
  return {
    id,
    status: "pending",
    content: {
      title: "Card payments for the Fernhill booking site",
      summary: "Added card payments to the booking flow with a hosted checkout page.",
      period: { start: "2026-10-12", end: "2026-10-30" },
      project: { name: "Fernhill bookings", visibility: "private" },
      technologies: ["TypeScript", "Stripe"],
      category: "payments",
      candidate_role: ["implemented"],
      links: [{ kind: "pull-request", url: "https://git.example.test/fernhill/bookings/pull/42" }],
      metrics: [],
    },
    possible_duplicate_of: [],
    screening: { verdict: "clear" },
    created_at: "2026-11-03T10:00:00.000Z",
    ...overrides,
  };
}

const props: WorkJournalPanelProps = {
  intake: true,
  notes: [],
  knowledgeBases: [{ id: "kb-1", name: "Career evidence" }],
  onReview: async () => undefined,
};

describe("the note approved last", () => {
  const shown = (profile: WorkJournalApproved["profile"]) =>
    renderToStaticMarkup(
      <WorkJournalPanel {...props} approved={{ title: "Fernhill sync", profile }} />,
    );

  it("says what it added, and shows a differing figure beside the profile's", () => {
    const html = shown({
      status: "added",
      added: 2,
      disagreements: [{ found: "Errors fell to 1%", profile: "Errors fell to 5%" }],
    });
    expect(html).toContain("Approved: Fernhill sync");
    expect(html).toContain("2 facts were added to your career profile.");
    expect(html).toContain("The note says: Errors fell to 1%");
    expect(html).toContain("Your profile says: Errors fell to 5%");
    expect(shown({ status: "added", added: 1 })).not.toContain("Different from your profile");
  });

  it.each([
    [{ status: "nothing-new" }, "It added nothing"],
    [{ status: "no-profile" }, "when you build it"],
    [{ status: "withheld" }, "its sensitivity keeps it out"],
    [undefined, "now part of your career evidence"],
  ] as const)("explains %o", (profile, text) => {
    expect(shown(profile)).toContain(text);
  });
});

describe("work journal view model", () => {
  it("lists pending notes newest first with their pending duplicates", () => {
    const items = workJournalReviewItems([
      note("wjn_a", { created_at: "2026-11-03T09:00:00.000Z" }),
      note("wjn_b", { possible_duplicate_of: ["wjn_a", "wjn_gone"] }),
      note("wjn_c", { status: "approved" }),
    ]);
    expect(items.map((item) => item.note.id)).toEqual(["wjn_b", "wjn_a"]);
    expect(items[0]?.duplicates.map((duplicate) => duplicate.id)).toEqual(["wjn_a"]);
    expect(items[1]?.duplicates).toEqual([]);
  });

  it("reads periods and screening in words, and holds what screening flagged", () => {
    expect(workJournalPeriod({ start: "2026-10" })).toBe("2026-10");
    expect(workJournalPeriod({ start: "2026-10-12", end: "2026-10-30" })).toBe(
      "2026-10-12 to 2026-10-30",
    );
    expect(workJournalScreening({ verdict: "clear" }).held).toBe(false);
    expect(workJournalScreening({ verdict: "flagged" })).toMatchObject({
      label: "Quarantined: flagged",
      held: true,
    });
    expect(workJournalScreening({ verdict: "unscreened" }).held).toBe(true);
  });

  it("turns the edit form into content and refuses an empty field before sending", () => {
    const { content } = note("wjn_a");
    const draft = workJournalEditDraft(content);
    expect(
      workJournalEditedContent(content, {
        ...draft,
        technologies: "TypeScript, Stripe, , TypeScript, Postgres",
        visibility: "public",
      }),
    ).toEqual({
      content: {
        ...content,
        technologies: ["TypeScript", "Stripe", "Postgres"],
        project: { name: "Fernhill bookings", visibility: "public" },
      },
    });
    expect(workJournalEditedContent(content, { ...draft, technologies: " , " })).toEqual({
      problem: "Name at least one technology.",
    });
    expect(workJournalEditedContent(content, { ...draft, roles: [] })).toEqual({
      problem: "Choose what the candidate did.",
    });
  });

  it("explains a quarantine refusal and passes other messages through", () => {
    expect(workJournalRefusal("note_quarantined", "x")).toContain("cannot be approved");
    expect(workJournalRefusal("something_else", "The server said no.")).toBe("The server said no.");
  });
});

describe("work journal panel", () => {
  it("says how the switch is set, links to Settings, and shows an empty list", () => {
    const on = renderToStaticMarkup(
      <WorkJournalPanel {...props} onOpenSettings={() => undefined} />,
    );
    expect(on).toContain("Agents can add notes.");
    expect(on).toContain("Change in Settings");
    expect(on).not.toContain('type="checkbox"');
    expect(on).toContain("No notes wait for review.");

    const off = renderToStaticMarkup(
      <WorkJournalPanel {...props} intake={false} onOpenSettings={() => undefined} />,
    );
    expect(off).toContain("Agents cannot add notes yet.");
    expect(off).toContain("Turn on in Settings");
  });

  it("shows no link where Settings cannot be opened, and no status until read", () => {
    expect(renderToStaticMarkup(<WorkJournalPanel {...props} />)).not.toContain("Settings");
    expect(renderToStaticMarkup(<WorkJournalPanel {...props} intake={undefined} />)).not.toContain(
      "add notes",
    );
  });

  it("shows a pending note's details and approves into the first knowledge base by default", () => {
    const html = renderToStaticMarkup(<WorkJournalPanel {...props} notes={[note("wjn_a")]} />);
    expect(html).toContain("Card payments for the Fernhill booking site");
    expect(html).toContain("2026-10-12 to 2026-10-30 · Fernhill bookings (private)");
    expect(html).toContain("TypeScript, Stripe · Implemented");
    expect(html).toContain("<summary>1 link</summary>");
    expect(html).toContain("https://git.example.test/fernhill/bookings/pull/42");
    expect(html).toContain("Screened: clear");
    expect(html).toContain("Approve as career evidence");
    expect(html).toContain('<option value="kb-1" selected="">Career evidence</option>');
  });

  it("puts a likely duplicate side by side and still preselects Approve", () => {
    const html = renderToStaticMarkup(
      <WorkJournalPanel
        {...props}
        notes={[
          note("wjn_a", { created_at: "2026-11-03T09:00:00.000Z" }),
          note("wjn_b", { possible_duplicate_of: ["wjn_a"] }),
        ]}
      />,
    );
    expect(html).toContain("Likely the same work:");
    expect(html).toMatch(/checked="" value="approve"/u);
    expect(html).toContain('value="merge"');
    expect(html).not.toMatch(/checked="" value="merge"/u);
  });

  it("never offers Approve for a quarantined note", () => {
    const html = renderToStaticMarkup(
      <WorkJournalPanel
        {...props}
        notes={[note("wjn_a", { screening: { verdict: "flagged" } })]}
      />,
    );
    expect(html).toContain("Quarantined: flagged");
    expect(html).toContain("Screening held this note back.");
    expect(html).not.toContain('value="approve"');
    expect(html).toMatch(/checked="" value="edit"/u);
  });
});

describe("work journal provenance", () => {
  const base = {
    id: "wjn_fixture0001",
    status: "pending",
    possible_duplicate_of: [],
    screening: { verdict: "clear" },
    created_at: "2026-11-03T10:00:00.000Z",
  } as unknown as Parameters<typeof workJournalProvenance>[0];

  it("shows the outcome and proof of work without a pull request, and nothing for shipped work", () => {
    const diagnosed = note("wjn_d", {
      content: {
        ...note("wjn_d").content,
        title: "Traced gateway timeouts on a load-balanced API",
        links: [],
        outcome: "diagnosed",
        verified_by: "reproduced under load and confirmed in the access logs",
      },
    });
    expect(workJournalOutcome(diagnosed.content)).toEqual({
      outcome: "diagnosed",
      label: "Diagnosed",
      proof: "Verified by: reproduced under load and confirmed in the access logs",
    });
    expect(workJournalOutcome(note("wjn_a").content)).toBeNull();
    expect(workJournalOutcome({ ...note("wjn_a").content, outcome: "shipped" })).toBeNull();

    const html = renderToStaticMarkup(<WorkJournalPanel {...props} notes={[diagnosed]} />);
    expect(html).toContain("work-journal-outcome-diagnosed");
    expect(html).toContain("Verified by: reproduced under load and confirmed in the access logs");
    expect(
      renderToStaticMarkup(<WorkJournalPanel {...props} notes={[note("wjn_a")]} />),
    ).not.toContain("work-journal-outcome");
  });

  it("keeps the outcome and proof through an edit", () => {
    const content = {
      ...note("wjn_a").content,
      outcome: "fixed" as const,
      verified_by: "load test passed",
    };
    const edited = workJournalEditedContent(content, workJournalEditDraft(content));
    expect("content" in edited && edited.content.outcome).toBe("fixed");
    expect("content" in edited && edited.content.verified_by).toBe("load test passed");
  });

  it("names the filing and amending agent tokens, and nothing for an owner's note", () => {
    expect(workJournalProvenance(base)).toBeNull();
    expect(workJournalProvenance({ ...base, agent_token_id: "dlat_fixtureAAAA" })).toBe(
      "Filed by agent token dlat_fixtureAAAA.",
    );
    expect(
      workJournalProvenance({
        ...base,
        agent_token_id: "dlat_fixtureAAAA",
        amended_by_agent_token_ids: ["dlat_fixtureAAAA", "dlat_fixtureBBBB"],
      }),
    ).toBe("Filed by agent token dlat_fixtureAAAA; amended by dlat_fixtureBBBB.");
  });

  it("names a token by its label when the host knows it", () => {
    const names = new Map([["dlat_fixtureAAAA", "Claude Code on my laptop"]]);
    expect(
      workJournalProvenance(
        {
          ...base,
          agent_token_id: "dlat_fixtureAAAA",
          amended_by_agent_token_ids: ["dlat_fixtureBBBB"],
        },
        names,
      ),
    ).toBe("Filed by Claude Code on my laptop; amended by dlat_fixtureBBBB.");
  });
});

describe("project cards in the work journal (#2895)", () => {
  it("shows the counted facts and each highlight's source before approval", () => {
    const card = note("wjn_card", {
      project_card: {
        purpose: "A command-line tool that plans tide-safe kayak trips",
        role: "sole-author",
        contribution: {
          own_commits: 412,
          total_commits: 430,
          first_commit: "2025-10-02",
          last_commit: "2026-11-10",
          merged_pull_requests: 37,
          other_contributors: 2,
        },
        scale: { releases: 9, automated_tests: true },
        highlights: [{ text: "Caches tide tables for offline trips", source: "README.md" }],
      },
    });
    const html = renderToStaticMarkup(<WorkJournalPanel {...props} notes={[card]} />);
    expect(html).toContain("Code project");
    expect(html).toContain("Sole author");
    expect(html).toContain("412 of 430 commits (96%), 2025-10-02 to 2026-11-10");
    expect(html).toContain("Merged pull requests: 37");
    expect(html).toContain("Releases: 9");
    expect(html).toContain("Caches tide tables for offline trips");
    expect(html).toContain("(README.md)");
  });
});
