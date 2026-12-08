import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { CareerEvidenceStatus } from "./career-evidence.js";
import {
  CareerEvidenceCardView,
  type CareerEvidenceCardViewProps,
} from "./career-evidence-card.js";
import { DisplayPreferenceProvider } from "./display-preference.js";

const setup = {
  evidenceSourceCount: 0,
  retrievalStatus: "not-indexed" as const,
  selectedEvidenceChunkCount: 0,
  selectedEvidenceSourceCount: 0,
};

function render(
  status: CareerEvidenceStatus,
  overrides: Partial<CareerEvidenceCardViewProps> = {},
): string {
  return renderToStaticMarkup(
    <CareerEvidenceCardView
      status={status}
      setup={setup}
      pending={false}
      disabled={false}
      message={null}
      error={null}
      url=""
      onUrlChange={() => undefined}
      onAddFile={() => undefined}
      onAddUrl={() => undefined}
      onChooseKnowledgeBase={() => undefined}
      canAddFile
      canAddUrl
      {...overrides}
    />,
  );
}

const fresh: CareerEvidenceStatus = { kind: "none" };

describe("Career evidence card without a selected base", () => {
  it("creates the base on the first add when the workspace has no legacy evidence", () => {
    const html = render(fresh, { automatic: true });
    expect(html).toContain("No career evidence yet");
    expect(html).toContain("Your CV is enough to start");
    expect(html).toContain("Add your career documents");
    expect(html).not.toContain("knowledge base");
    expect(html).toContain(">Add documents<");
    expect(html).toContain(">Review and fetch source URL<");
    expect(html).not.toContain("legacy");
    expect(html).not.toContain("Import legacy evidence");
    expect(html).toContain("Start here");
  });

  it("lists workspace evidence files read-only: no import offer, and the first add still creates a base", () => {
    const html = render(fresh, {
      automatic: true,
      setup: { ...setup, evidenceSourceCount: 3 },
    });
    expect(html).toContain("Workspace evidence files: 3 files");
    expect(html).toContain("Runs use these files until you add a document here.");
    expect(html).not.toContain("knowledge base");
    expect(html).not.toContain("No career evidence yet");
    expect(html).toContain(">Add documents<");
    expect(html).not.toContain("legacy");
    expect(html).not.toContain("Import legacy evidence");
    expect(html).not.toContain("Keep using");
    expect(html).toContain("Ready");
  });

  it("keeps the knowledge base choice beside workspace files under Show everything", () => {
    const html = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <CareerEvidenceCardView
          status={fresh}
          setup={{ ...setup, evidenceSourceCount: 3 }}
          pending={false}
          disabled={false}
          message={null}
          error={null}
          url=""
          onUrlChange={() => undefined}
          onAddFile={() => undefined}
          onAddUrl={() => undefined}
          onChooseKnowledgeBase={() => undefined}
          canAddFile
          canAddUrl
          automatic
        />
      </DisplayPreferenceProvider>,
    );
    expect(html).toContain("Runs use these files while no knowledge base is selected.");
    expect(html).toContain(">Create or choose a knowledge base<");
  });

  it("takes several URLs and says how many it will fetch", () => {
    const html = render(fresh, {
      automatic: true,
      url: "https://example.com/a\nhttps://example.com/b https://example.com/a",
    });
    expect(html).toContain("Or provide public URLs, one per line");
    expect(html).toContain("<textarea");
    expect(html).toContain(">Review and fetch 2 source URLs<");
  });

  it("asks for one URL at a time on legacy evidence", () => {
    const html = render(fresh, { url: "https://example.com/a\nhttps://example.com/b" });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Legacy evidence takes one URL at a time</);
    expect(render(fresh, { url: "https://example.com/a" })).toContain(
      ">Add URL to legacy evidence<",
    );
  });

  it("keeps the legacy path in a host that cannot create a base", () => {
    const html = render(fresh, { setup: { ...setup, evidenceSourceCount: 3 } });
    expect(html).toContain("No knowledge base selected");
    expect(html).not.toContain("Import legacy evidence");
  });
});

describe("Career evidence card on the simple path", () => {
  const selected: CareerEvidenceStatus = {
    kind: "selected",
    storeId: "store-1",
    knowledgeBaseId: "kb-1",
    displayName: "Career evidence",
    sourceCount: 2,
    blockedCount: 0,
  };

  it("says the documents are kept together and hides the knowledge base controls behind Change", () => {
    const html = render(selected, {
      automatic: true,
      knowledgeBase: <section>Knowledge base controls</section>,
    });
    expect(html).toContain("All your documents are kept together");
    expect(html).toContain(">Change</button>");
    expect(html).not.toContain("Knowledge base controls");
  });

  it("shows the knowledge base controls when the host cannot make the base itself", () => {
    const html = render(selected, {
      knowledgeBase: <section>Knowledge base controls</section>,
    });
    expect(html).toContain("Knowledge base controls");
    expect(html).not.toContain("All your documents are kept together");
  });
});
