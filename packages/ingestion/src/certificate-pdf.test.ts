import { describe, expect, it } from "vitest";

import { readCertificatePdf } from "./certificate-pdf.js";

function pdf(lines: readonly string[], link?: string, info = ""): Uint8Array {
  const content = lines
    .map((line, index) => `BT /F1 12 Tf 72 ${700 - index * 20} Td (${line}) Tj ET`)
    .join("\n");
  const note =
    link === undefined
      ? ""
      : `6 0 obj\n<< /Type /Annot /A << /S /URI /URI (${link}) >> >>\nendobj\n`;
  return new TextEncoder().encode(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n${note}${info === "" ? "" : `7 0 obj\n${info}\nendobj\n`}%%EOF`,
  );
}

describe("certificates in PDF (#4358)", () => {
  it("guesses the name, date and link of a course certificate", () => {
    const course = pdf(
      [
        "Certificate of Completion",
        "Ada Example",
        "has successfully completed",
        "Reading the Tides",
        "July 22, 2026",
      ],
      "https://verify.example/c/abc",
    );
    expect(readCertificatePdf(course)).toEqual({
      certificate: "yes",
      guess: {
        kind: "course",
        name: "Reading the Tides",
        issuedOn: "2026-07-22",
        url: "https://verify.example/c/abc",
      },
    });
  });

  it("tells the two dates apart when their labels stand elsewhere", () => {
    const certificate = pdf([
      "This acknowledges that",
      "has successfully completed all the requirements to be recognized as a",
      "Example Cloud Certified",
      "May 18, 2025",
      "May 18, 2028",
      "Ada Example",
      "Issued Date:",
      "Expiration Date:",
      "Associate Harbour Engineer",
    ]);
    expect(readCertificatePdf(certificate).guess).toMatchObject({
      name: "Associate Harbour Engineer",
      issuer: "Example Cloud",
      issuedOn: "2025-05-18",
      expiresOn: "2028-05-18",
    });
  });

  it("reads a course certificate that names who offers it", () => {
    const course = pdf([
      "May 4, 2025",
      "Ada Example",
      "Essentials of Harbour Infrastructure: Core",
      "Services",
      "an online non-credit course authorized by Example Cloud and offered through Example Campus",
      "has successfully completed",
    ]);
    expect(readCertificatePdf(course).guess).toMatchObject({
      kind: "course",
      name: "Essentials of Harbour Infrastructure: Core Services",
      issuer: "Example Cloud",
      issuedOn: "2025-05-04",
    });
  });

  it("takes the issuer from the signature", () => {
    const certificate = pdf([
      "This is to certify that",
      "Ada Example",
      "has met the requirements at the Harbour 9 Certified level.",
      "Date certified: 6 September 2019",
      "Grace Sample, President and CEO, The Harbour Group",
    ]);
    expect(readCertificatePdf(certificate).guess).toMatchObject({
      name: "Harbour 9 Certified",
      issuer: "The Harbour Group",
      issuedOn: "2019-09-06",
    });
  });

  it("leaves out what it cannot tell", () => {
    const two = readCertificatePdf(
      pdf([
        "Certificate",
        "Ada Example",
        "Harbour school of the northern coast",
        "3 May 2025",
        "9 June 2025",
        "04/05/2025",
      ]),
    );
    expect(two.certificate).toBe("yes");
    expect(two.guess).not.toHaveProperty("name");
    expect(two.guess).not.toHaveProperty("issuedOn");
    expect(readCertificatePdf(new TextEncoder().encode("%PDF-1.7 /Encrypt"))).toEqual({
      certificate: "unclear",
      guess: {},
    });
  });

  it("keeps a certificate that is only a picture, with its title and the day it was made", () => {
    const picture = pdf(
      [],
      undefined,
      "<< /Title (Harbour Safety) /CreationDate (D:20250302101500Z) >>",
    );
    expect(readCertificatePdf(picture)).toEqual({
      certificate: "yes",
      guess: { kind: "certification", name: "Harbour Safety" },
      fileDate: "2025-03-02",
    });
  });

  it("tells slides, guides and a failed exam from a certificate", () => {
    const slide = [
      "Harbour Basics",
      "Tides rise and fall twice a day in most places on the coast, so read the table.",
    ];
    const guide = Array.from({ length: 60 }, () => "What the certification exam asks for");
    const failed = [
      "Harbour Engineer certification",
      "Score report for Ada Example",
      "Result: Fail",
    ];
    for (const lines of [slide, guide, failed]) {
      expect(readCertificatePdf(pdf(lines)).certificate).toBe("no");
    }
  });
});
