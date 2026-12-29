import { describe, expect, it } from "vitest";

import { FeaturePreviewsConfigError, featureFor, readFeatureReach } from "./feature-previews.js";

const env = {
  DRAFT_LOOP_PREVIEW_FEATURES: " certifications , later-feature ",
  DRAFT_LOOP_PREVIEW_ORGANISATIONS: "org-a, org-b",
};

describe("feature previews", () => {
  it("shows a previewed feature to the listed organisations only", () => {
    const reach = readFeatureReach(env, "certifications", false);
    expect(featureFor(reach, "org-a")).toBe("preview");
    expect(featureFor(reach, "org-b")).toBe("preview");
    expect(featureFor(reach, "org")).toBe("off");
    expect(featureFor(reach, "")).toBe("off");
  });

  it("keeps a feature off that is not in preview, or that nobody is listed for", () => {
    expect(readFeatureReach(env, "repository-facts", false)).toEqual({ kind: "off" });
    expect(readFeatureReach({}, "certifications", false)).toEqual({ kind: "off" });
    const nobody = { ...env, DRAFT_LOOP_PREVIEW_ORGANISATIONS: " , " };
    expect(readFeatureReach(nobody, "certifications", false)).toEqual({ kind: "off" });
    expect(featureFor(undefined, "org-a")).toBe("off");
  });

  it("reaches everyone once the feature's own setting is on", () => {
    expect(featureFor(readFeatureReach(env, "certifications", true), "org-z")).toBe("on");
  });

  it("refuses a list that does not hold organisation ids, without repeating it", () => {
    for (const wrong of ["*", "../org", "org a"]) {
      const read = () =>
        readFeatureReach({ DRAFT_LOOP_PREVIEW_ORGANISATIONS: wrong }, "certifications", false);
      expect(read).toThrow(FeaturePreviewsConfigError);
      expect(read).not.toThrow(wrong);
    }
  });
});
