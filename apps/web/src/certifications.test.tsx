import { ApiRequestError } from "@draft-loop/client-core/api-client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CertificationsPanel } from "./certifications.js";
import {
  addCounts,
  type CareerCertification,
  certificationDate,
  certificationDetails,
  certificationStanding,
  certificationsChanged,
  certificationsOff,
  certificationsProblem,
  importText,
  leftOutText,
  noCounts,
  unopenedText,
} from "./certifications-model.js";

const certification = (extra: Partial<CareerCertification> = {}): CareerCertification => ({
  id: "certification-0123456789abcdef",
  kind: "certification",
  name: "Harbour Data Engineer",
  issuer: "Example Cloud",
  issuedOn: "2025-07",
  expiresOn: "2027-07-03",
  origin: "badge",
  importedAt: "2026-05-02T10:00:00Z",
  held: "added",
  disagrees: false,
  inProfile: true,
  expired: false,
  ...extra,
});
const render = (
  certifications: readonly CareerCertification[],
  extra: { readonly result?: string; readonly problems?: readonly string[] } = {},
) =>
  renderToStaticMarkup(
    <CertificationsPanel
      view={{ certifications }}
      busy={false}
      problems={[]}
      onImport={() => undefined}
      onInclude={() => undefined}
      {...extra}
    />,
  );

describe("the certifications part of the Career evidence page", () => {
  it("takes files and shows each certification with a switch to take it out", () => {
    expect(render([])).toContain('type="file"');
    expect(render([])).toContain("No certification has been added yet.");
    const html = render([certification({ url: "https://badges.example/1" })]);
    expect(html).toContain('href="https://badges.example/1"');
    expect(html).toContain("Example Cloud · issued Jul 2025 · valid until 3 Jul 2027");
    expect(html).toContain('aria-checked="true"');
    expect(render([certification({ inProfile: false })])).toContain('aria-checked="false"');
  });

  it("says so while other accounts do not see it", () => {
    expect(render([])).not.toContain("before everyone else");
    const html = renderToStaticMarkup(
      <CertificationsPanel
        view={{ certifications: [], preview: true }}
        busy={false}
        problems={[]}
        onImport={() => undefined}
        onInclude={() => undefined}
      />,
    );
    expect(html).toContain("Your account sees this before everyone else.");
  });

  it("offers no switch where the import added nothing", () => {
    const listed = certification({ held: "listed", profileText: "AWS, Harbour Data Engineer" });
    expect(render([listed])).not.toContain('role="switch"');
    expect(certificationStanding(listed)).toBe(
      "Already in your profile: AWS, Harbour Data Engineer",
    );
    expect(certificationStanding({ ...listed, disagrees: true })).toContain("another year");
    expect(certificationStanding({ ...listed, inProfile: false })).toContain("no longer names it");
  });

  it("marks a course and an expired certification", () => {
    const html = render([certification({ kind: "course", expired: true, expiresOn: "2024" })]);
    expect(html).toContain("Course");
    expect(html).toContain("Expired");
    expect(html).toContain("expired 2024");
    expect(html).toContain("New CVs still mention it");
    expect(render([certification()])).not.toContain("New CVs still mention it");
    expect(certificationDetails(certification({ expiresOn: undefined as never }))).toBe(
      "Example Cloud · issued Jul 2025",
    );
    expect(certificationDate("2025")).toBe("2025");
  });

  it("says what an import did, over several files, and why a file was refused", () => {
    const counts = addCounts(
      { added: 2, completed: 1, unchanged: 0, skipped: 0 },
      { added: 0, completed: 0, unchanged: 1, skipped: 1 },
    );
    expect(importText(counts)).toBe(
      "2 certifications added to your profile. 1 already in your profile gained its missing dates. 1 was already known, with nothing to add. 1 line without a name was skipped.",
    );
    expect(importText(noCounts)).toBe("The file lists no certification.");
    expect(leftOutText(1)).toContain("1 other file does not");
    expect(unopenedText(["a", "b", "c", "d"])).toContain("4 files could not be opened: a, b, c….");
    const refusal = (code: string, status = 422) => new ApiRequestError(status, code, "English");
    expect(certificationsProblem(refusal("file_archive"))).toContain("Certifications.csv");
    expect(certificationsProblem(refusal("payload_too_large", 413))).toContain("5 MB");
    expect(certificationsProblem(refusal("storage_consent_required", 409))).toContain("permission");
    expect(render([], { problems: ["badge.pdf: refused"] })).toContain('role="alert"');
  });

  it("shows nothing on a server without the feature, and tells the page of a change", () => {
    expect(certificationsOff(new ApiRequestError(404, "certifications_off", "Off"))).toBe(true);
    expect(certificationsOff(new Error("offline"))).toBe(false);
    const before = { certifications: [certification()] };
    expect(certificationsChanged(before, before)).toBe(false);
    expect(
      certificationsChanged(before, { certifications: [certification({ inProfile: false })] }),
    ).toBe(true);
  });
});
