import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CareerEvidencePage, CareerProfilePage } from "./career-pages.js";
import {
  EvidenceSignpost,
  evidenceSignpostText,
  nextProfileDropState,
  ProfileSignpostArea,
  profileSignpostText,
} from "./career-signposts.js";
import { DisplayPreferenceProvider } from "./display-preference.js";

const noop = () => undefined;
const frame = {
  errorMessage: null,
  onOpenStep: { evidence: noop, profile: noop, applications: noop },
};

/** Show everything keeps the signposts on the pages; the simple displays rely on the switch. */
function renderEverything(node: ReactNode): string {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
      {node}
    </DisplayPreferenceProvider>,
  );
}

describe("career signposts", () => {
  it("leaves the pages without a signpost on the simple displays", () => {
    expect(
      renderToStaticMarkup(<CareerProfilePage {...frame} workflow={<p>Workflow</p>} />),
    ).not.toContain("career-signpost-neutral");
    expect(renderToStaticMarkup(<CareerEvidencePage {...frame} />)).not.toContain(
      "career-signpost",
    );
  });

  it("points from the profile page to Career evidence for documents, above the workflow", () => {
    const html = renderEverything(
      <CareerProfilePage {...frame} workflow={<section id="workflow" />} />,
    );
    expect(html).toContain(profileSignpostText().lead);
    expect(html).toContain(profileSignpostText().body);
    expect(html).toContain(`${profileSignpostText().action} <span aria-hidden="true">→</span>`);
    expect(html.indexOf("career-signpost")).toBeLessThan(html.indexOf('id="workflow"'));
    expect(html).not.toContain(evidenceSignpostText().lead);
  });

  it("points from the evidence page to Career profile for facts, before the evidence card", () => {
    const html = renderEverything(
      <CareerEvidencePage {...frame} card={<section id="evidence-card" />} />,
    );
    expect(html).toContain(evidenceSignpostText().body);
    expect(html).toContain(evidenceSignpostText().action);
    expect(html.indexOf("career-signpost")).toBeLessThan(html.indexOf('id="evidence-card"'));
    expect(html).not.toContain(profileSignpostText().lead);
  });

  it("offers no signpost to a page the host cannot open", () => {
    const evidence = renderEverything(
      <CareerEvidencePage {...frame} onOpenStep={{ evidence: noop, applications: noop }} />,
    );
    expect(evidence).not.toContain("career-signpost");
    const profile = renderToStaticMarkup(
      <ProfileSignpostArea onOpenEvidence={undefined}>
        <p>Workflow</p>
      </ProfileSignpostArea>,
    );
    expect(profile).toBe("<p>Workflow</p>");
  });

  it("renders the evidence signpost with its button", () => {
    const html = renderToStaticMarkup(<EvidenceSignpost onOpenProfile={noop} />);
    expect(html).toContain('<aside class="career-signpost career-signpost-neutral">');
    expect(html).toContain('type="button">Open Career profile');
  });

  it("points to Career evidence while a file hovers and says it was not added after a drop", () => {
    expect(nextProfileDropState("none", "dragover")).toBe("dragging");
    expect(nextProfileDropState("dragging", "dragleave")).toBe("none");
    expect(nextProfileDropState("dragging", "drop")).toBe("dropped");
    expect(nextProfileDropState("dropped", "dragleave")).toBe("dropped");
    expect(nextProfileDropState("dropped", "dragover")).toBe("dragging");
  });
});
