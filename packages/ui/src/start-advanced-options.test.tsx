import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StartAdvancedOptions } from "./start-advanced-options.js";
import {
  rawJobDescriptionChoiceLabel,
  rawJobDescriptionChoiceNote,
  rawJobDescriptionOverDraftLabel,
} from "./start-requirements-model.js";

const raw = (chosen: boolean) => ({ chosen, onChange: () => undefined });

describe("the review step's Advanced options", () => {
  it("is one folded section holding the choice as a row with a button, not a checkbox", () => {
    const html = renderToStaticMarkup(<StartAdvancedOptions rawJobDescription={raw(false)} />);
    expect(html.match(/<details/g)).toHaveLength(1);
    expect(html).toContain("<summary>Advanced options</summary>");
    expect(html).toContain(rawJobDescriptionChoiceLabel());
    expect(html).toContain(rawJobDescriptionChoiceNote());
    expect(html).toContain('<span class="meta-chip">Off</span>');
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain(rawJobDescriptionOverDraftLabel());
  });

  it("states the raw job description outside the fold and on its line once chosen", () => {
    const html = renderToStaticMarkup(<StartAdvancedOptions rawJobDescription={raw(true)} />);
    expect(html).toContain('<span class="advanced-options-note"> · raw job description</span>');
    expect(html).toContain('<span class="meta-chip">On</span>');
    expect(html).toMatch(
      new RegExp(
        `</details><p class="start-requirements-line" role="status">${rawJobDescriptionOverDraftLabel().replace(/[()]/g, "\\$&")}</p>`,
      ),
    );
  });

  it("offers the raw job description with a button", () => {
    const html = renderToStaticMarkup(<StartAdvancedOptions rawJobDescription={raw(false)} />);
    expect(html).toContain(">Use the raw job description</button>");
  });

  it("shows nothing without a choice to offer", () => {
    expect(renderToStaticMarkup(<StartAdvancedOptions />)).toBe("");
  });
});
