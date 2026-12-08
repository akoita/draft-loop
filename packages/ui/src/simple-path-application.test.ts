import { describe, expect, it } from "vitest";

import { emptyNewApplicationDraft } from "./new-application-model.js";
import { nameFromJob, simplePathDraft } from "./simple-path-application.js";

const frenchJob =
  "Nous recherchons une ingénieure plateforme pour rejoindre notre équipe. Vous serez responsable de la conception des outils internes, avec les équipes produit et données.";

describe("naming an application from its job", () => {
  it("takes the job ad's first line with words in it", () => {
    expect(
      nameFromJob({
        ...emptyNewApplicationDraft,
        jobText: "\n---\nAcme — Platform engineer\nWe build",
      }),
    ).toBe("Acme — Platform engineer");
  });

  it("names a job page by its site and a file by its name", () => {
    expect(
      nameFromJob({
        ...emptyNewApplicationDraft,
        jobKind: "url",
        jobUrl: "https://www.acme.com/jobs/1",
      }),
    ).toBe("Job at acme.com");
    expect(
      nameFromJob({
        ...emptyNewApplicationDraft,
        jobKind: "file",
        jobFile: {
          name: "acme_platform-engineer.pdf",
          mediaType: "application/pdf",
          bytes: new Uint8Array(),
        },
      }),
    ).toBe("acme platform engineer");
  });

  it("shortens a long first line", () => {
    const name = nameFromJob({ ...emptyNewApplicationDraft, jobText: "Word ".repeat(40) });
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name.endsWith("…")).toBe(true);
  });
});

describe("the draft Redakloop completes", () => {
  it("keeps what the person gave", () => {
    const draft = { ...emptyNewApplicationDraft, name: "Mine", jobText: frenchJob, language: "en" };
    expect(simplePathDraft(draft, true)).toEqual(draft);
  });

  it("fills the name and the job ad's language", () => {
    const completed = simplePathDraft({ ...emptyNewApplicationDraft, jobText: frenchJob }, true);
    expect(completed.name).toBe(frenchJob.slice(0, 79).trimEnd() + "…");
    expect(completed.language).toBe("fr");
  });

  it("leaves the language to a host that cannot set it", () => {
    expect(
      simplePathDraft({ ...emptyNewApplicationDraft, jobText: frenchJob }, false).language,
    ).toBe("");
  });
});
