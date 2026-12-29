import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { unusedClient } from "./shared.test-support.js";
import { webHostPanels } from "./web-host-panels.js";

describe("the web's host panels", () => {
  it("adds the storage permission and the start dialog's panel in sign-in mode", () => {
    const panels = webHostPanels(unusedClient, "sign-in", undefined);

    expect(renderToStaticMarkup(panels.evidenceBefore?.({ onDone: () => undefined }))).toContain(
      "Reading the candidate&#x27;s consents",
    );
    expect(panels.startDialog).toBeDefined();
    expect(panels.reviewShare).toBeDefined();
    expect(panels.evidenceAfter?.({ revision: 0 })).toBeDefined();
  });

  it("adds neither in owner-token mode, where the server enforces neither", () => {
    const panels = webHostPanels(unusedClient, "owner", undefined);

    expect(panels.evidenceBefore).toBeUndefined();
    expect(panels.startDialog).toBeUndefined();
    expect(panels.reviewShare).toBeUndefined();
    expect(panels.evidenceAfter?.({ revision: 0 })).toBeDefined();
  });

  it("adds the work journal review in both modes, which both serve it (#2783)", () => {
    const owner = renderToStaticMarkup(
      webHostPanels(unusedClient, "owner", undefined).evidenceAfter?.({ revision: 0 }),
    );
    const signIn = renderToStaticMarkup(
      webHostPanels(unusedClient, "sign-in", undefined).evidenceAfter?.({ revision: 0 }),
    );

    expect(owner).toContain(">Work journal</span>");
    expect(owner).not.toContain("Accept notes from agents");
    expect(signIn).toContain(">Work journal</span>");
    expect(webHostPanels(unusedClient, "sign-in", undefined).homeEvidence).toBeDefined();
  });

  it("shows the career interview and its way to start to signed-in users too (#2735)", () => {
    const panels = webHostPanels(unusedClient, "sign-in", undefined);
    const signIn = renderToStaticMarkup(panels.evidenceAfter?.({ revision: 0 }));

    expect(signIn).toContain(">Career interview</span>");
    expect(signIn).toContain("Start a conversation");
    expect(panels.careerConversation).toBe(true);
    expect(webHostPanels(unusedClient, "owner", undefined).careerConversation).toBe(true);
  });

  it("puts the optional panels most used first, and private sections in Advanced options", () => {
    const owner = renderToStaticMarkup(
      webHostPanels(unusedClient, "owner", undefined).evidenceAfter?.({ revision: 0 }),
    );
    const interview = owner.indexOf(">Career interview</span>");
    const journal = owner.indexOf(">Work journal</span>");
    const advanced = renderToStaticMarkup(
      webHostPanels(unusedClient, "owner", undefined).evidenceAdvanced?.({
        revision: 0,
        setNote: () => undefined,
      }),
    );

    expect(interview).toBeGreaterThan(-1);
    expect(interview).toBeLessThan(journal);
    expect(owner).not.toContain("Private sections");
    expect(advanced).toContain(">Private sections</h3>");
  });
});
