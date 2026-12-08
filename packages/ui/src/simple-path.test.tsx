import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChosenForYou } from "./chosen-for-you.js";
import { type DisplayMode, DisplayPreferenceProvider } from "./display-preference.js";
import {
  redakloopDecides,
  type SimplePathDecisionKey,
  simplePathDecisions,
  simplePathPageLength,
  takesSimplePath,
} from "./simple-path.js";

const modes: readonly (DisplayMode | null)[] = [null, "guided", "standard", "everything"];

/** The decisions that stay with the person whatever the display mode. */
const personsOwn: readonly SimplePathDecisionKey[] = [
  "display-mode",
  "add-documents",
  "fetch-page",
  "send-documents",
  "confirm-facts",
  "spend-credit",
  "disputed-claims",
  "approve",
];

describe("simple path decisions", () => {
  it("lists each decision once", () => {
    const keys = simplePathDecisions.map((decision) => decision.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(modes)("never takes spending, consent, claims or approval (%s)", (mode) => {
    for (const key of personsOwn) expect(redakloopDecides(mode, key)).toBe(false);
    expect(redakloopDecides(mode, "restart-stopped-run")).toBe(false);
  });

  it("takes the technical decisions on Guided, the simple view and before an answer", () => {
    for (const mode of [null, "guided", "standard"] as const) {
      expect(takesSimplePath(mode)).toBe(true);
      for (const decision of simplePathDecisions) {
        expect(redakloopDecides(mode, decision.key)).toBe(decision.owner === "redakloop");
      }
    }
  });

  it("takes nothing under Show everything", () => {
    expect(takesSimplePath("everything")).toBe(false);
    for (const decision of simplePathDecisions) {
      expect(redakloopDecides("everything", decision.key)).toBe(false);
    }
  });

  it("picks one page up to ten years of roles and two above", () => {
    expect(simplePathPageLength(3)).toBe("one-page");
    expect(simplePathPageLength(10)).toBe("one-page");
    expect(simplePathPageLength(11)).toBe("two-page");
  });
});

function render(mode: DisplayMode | null, node: React.ReactNode): string {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode, guideHidden: false } }}>
      {node}
    </DisplayPreferenceProvider>,
  );
}

describe("Chosen for you", () => {
  it("says what was chosen in one line with a way to change it", () => {
    const html = render(
      "guided",
      <ChosenForYou choices={["One page", "English"]}>
        <p>Detailed controls</p>
      </ChosenForYou>,
    );
    expect(html).toContain("Chosen for you:</span> One page · English");
    expect(html).toContain(">Change</button>");
    expect(html).not.toContain("Detailed controls");
  });

  it("offers no Change when there is nothing to change", () => {
    const html = render("standard", <ChosenForYou choices={["Modern PDF"]} />);
    expect(html).toContain("Modern PDF");
    expect(html).not.toContain("<button");
  });

  it("shows the detailed controls and no line under Show everything", () => {
    const html = render(
      "everything",
      <ChosenForYou choices={["One page"]}>
        <p>Detailed controls</p>
      </ChosenForYou>,
    );
    expect(html).toBe("<p>Detailed controls</p>");
  });
});
