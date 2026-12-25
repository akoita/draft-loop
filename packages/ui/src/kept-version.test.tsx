import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { changeMarksUnavailable, KeptVersionNote } from "./kept-version.js";
import { isKeptVersionInput } from "./kept-version-contract.js";
import { approvalEditNote } from "./review.js";

const kept = {
  version: 1,
  blockingFindings: 2,
  passedOverVersion: 2,
  passedOverBlockingFindings: 5,
};

describe("the note on a kept version (#4007)", () => {
  it("says which version was kept, why, and where the other one is", () => {
    const text = renderToStaticMarkup(<KeptVersionNote kept={kept} />);
    expect(text).toContain("The review kept version 1");
    expect(text).toContain("fewer blocking findings (2) than version 2");
    expect(text).toContain("Compare with v2");
  });

  it("says nothing when the review ended on its last version", () => {
    expect(renderToStaticMarkup(<KeptVersionNote kept={null} />)).toBe("");
    expect(renderToStaticMarkup(<KeptVersionNote kept={undefined} />)).toBe("");
  });

  it("offers change marks only against an earlier version (#4075)", () => {
    expect(changeMarksUnavailable(true, null)).toBeNull();
    expect(changeMarksUnavailable(false, null)).toContain("no previous version");
    expect(changeMarksUnavailable(true, kept)).toContain("Choose Compare with v2");
  });

  it("accepts only the view's own fields from a host", () => {
    expect(isKeptVersionInput(kept)).toBe(true);
    expect(isKeptVersionInput(null)).toBe(true);
    expect(isKeptVersionInput({ ...kept, version: -1 })).toBe(false);
    expect(isKeptVersionInput({ ...kept, extra: 1 })).toBe(false);
    expect(isKeptVersionInput("1")).toBe(false);
  });

  it("numbers an edited draft above the version set aside", () => {
    const artifact = { version: 1, sections: [] };
    expect(approvalEditNote(artifact, new Set(["block"]), 2)).toContain("makes v3");
  });
});
