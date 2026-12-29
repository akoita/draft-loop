import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CertificationForm, CertificationReview } from "./certification-review.js";
import {
  type CertificationDraft,
  datePattern,
  draftFrom,
  emptyDraft,
  entryOf,
  fileRole,
  pathHints,
  reviewOf,
  sharedWords,
} from "./certification-review-model.js";

const review = (drafts: readonly CertificationDraft[]) =>
  renderToStaticMarkup(
    <CertificationReview
      drafts={drafts}
      busy={false}
      onChange={() => undefined}
      onAdd={() => undefined}
      onCancel={() => undefined}
    />,
  );

describe("certificates from a folder (#4359)", () => {
  it("names a certificate from its file and folders when its text does not", () => {
    const shared = sharedWords([
      "Certificates/Example Campus/Example Campus-Knots-Ada Example.pdf",
      "Certificates/Harbour School/Ada Example-Tides.pdf",
    ]);
    expect(shared).toEqual(["Ada Example"]);
    const cases: readonly (readonly [string, string, string])[] = [
      [
        "Certificates/Example Campus/Example Campus-Knots-Ada Example.pdf",
        "Knots",
        "Example Campus",
      ],
      [
        "Certificates/Harbour School/Reading the Tides/certificate-a1b2c3d4e5f6-1784763543.pdf",
        "Reading the Tides",
        "Harbour School",
      ],
      [
        "Certificates/Harbour School/ada-example-safe-mooring-hs211-certificate.pdf",
        "Safe mooring hs211",
        "Harbour School",
      ],
      [
        "Certificates/Example Campus/Knots_UC-380aadee-6f86-4e65-ac8e-b61cd9cfaee2.pdf",
        "Knots",
        "Example Campus",
      ],
      ["Harbour School/Safe Mooring/certificate.pdf", "Safe Mooring", "Harbour School"],
      ["Certificates/Night Sailing/certificat_night.pdf", "Night", "Night Sailing"],
      [
        "Certificates/Harbour School/ada-exampel-safe-mooring.pdf",
        "Ada exampel safe mooring",
        "Harbour School",
      ],
      ["Certificates/Harbour School/ada-exmple-safe-mooring.pdf", "Safe mooring", "Harbour School"],
      ["certificate-1784763543.pdf", "", ""],
    ];
    for (const [path, name, issuer] of cases) {
      expect(pathHints(path, shared), path).toEqual({ name, issuer });
    }
  });

  it("prefers what the certificate says, and never takes the file's day as its date", () => {
    const draft = draftFrom(
      "Certificates/Harbour School/x.pdf",
      { certificate: "yes", guess: { name: "Safe Mooring" }, fileDate: "2026-07-22" },
      [],
    );
    expect(draft).toMatchObject({ chosen: true, issuer: "Harbour School", issuedOn: "" });
    expect(review([draft])).toContain("the day the file was made");
    expect(review([draft])).not.toContain("Who issued it?");
    expect(review([{ ...draft, issuer: "" }])).toContain("Who issued it?");
    expect(entryOf(draft)).toEqual({
      kind: "certification",
      name: "Safe Mooring",
      issuer: "Harbour School",
    });
  });

  it("shows one line a certification, and leaves doubtful and listed ones unticked", () => {
    const draft = (key: string, extra: Partial<CertificationDraft>): CertificationDraft => ({
      ...emptyDraft,
      key,
      ...extra,
    });
    const drafts = reviewOf(
      [
        draft("a", { name: "Tides" }),
        draft("b", { name: "tides", issuedOn: "2025" }),
        draft("c", { name: "Tides signed" }),
        draft("d", { name: "Knots" }),
        draft("e", { name: "Night Sailing", chosen: false, doubt: "unclear" }),
      ],
      [{ name: "KNOTS" }],
    );
    expect(drafts.map(({ key, chosen, doubt }) => [key, chosen, doubt])).toEqual([
      ["b", true, undefined],
      ["c", false, "unclear"],
      ["d", false, "listed"],
      ["e", false, "unclear"],
    ]);
    const html = review(drafts);
    expect(html).toContain("Add 1 to my profile");
    expect(html).toContain("Already in your list");
    // Only a ticked one has fields, so the others cannot block the button.
    expect(html.match(/type="url"/gu)).toHaveLength(1);
  });

  it("leaves out files that cannot be certificates", () => {
    expect(fileRole("Certificates/a.PDF")).toBe("pdf");
    expect(fileRole("Certificates/a.png")).toBe("badge");
    expect(fileRole("Certificates/a.jpeg")).toBe("picture");
    for (const path of [
      "a/notes.ipynb",
      "a/._a.pdf",
      "a/.DS_Store",
      "__MACOSX/a.pdf",
      "a/deck.pptx",
    ]) {
      expect(fileRole(path), path).toBeUndefined();
    }
  });

  it("has a form for one with its link", () => {
    const html = renderToStaticMarkup(<CertificationForm busy={false} onAdd={async () => true} />);
    expect(html).toContain('type="url"');
    expect(html).toContain("does not open it");
    const date = new RegExp(`^(?:${datePattern})$`, "u");
    for (const good of ["2025", "2025-07", "2025-07-14"]) expect(good).toMatch(date);
    for (const bad of ["25", "2025-13", "July 2025"]) expect(bad).not.toMatch(date);
  });
});
