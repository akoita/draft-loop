import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { certificationDate, readCertificationFile } from "./certification-file.js";

const bytes = (content: string) => new TextEncoder().encode(content);
const assertion = {
  "@context": "https://w3id.org/openbadges/v2",
  type: "Assertion",
  id: "https://badges.example/assertions/1",
  issuedOn: "2025-07-14T00:00:00Z",
  expires: "2027-07-14T00:00:00Z",
  badge: { name: "Harbour Data Engineer", issuer: { name: "Example Cloud" } },
};
const engineer = {
  kind: "certification",
  name: "Harbour Data Engineer",
  issuer: "Example Cloud",
  issuedOn: "2025-07-14",
  expiresOn: "2027-07-14",
  url: "https://badges.example/assertions/1",
};

function png(chunks: readonly (readonly [string, Buffer])[]): Uint8Array {
  const chunk = ([type, data]: readonly [string, Buffer]) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
  };
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ...[...chunks, ["IEND", Buffer.alloc(0)] as const].map(chunk),
    ]),
  );
}

describe("certification files (#4228)", () => {
  it("reads a badge as JSON, in a PNG, compressed or signed", () => {
    const json = JSON.stringify(assertion);
    const read = { origin: "badge", certifications: [engineer], skipped: 0 };
    expect(readCertificationFile(bytes(json))).toEqual(read);
    const plain = Buffer.from(`openbadges\0\0\0\0\0${json}`, "utf8");
    expect(readCertificationFile(png([["iTXt", plain]]))).toEqual(read);
    const packed = Buffer.concat([
      Buffer.from("openbadges\0\u0001\0\0\0", "latin1"),
      deflateSync(Buffer.from(json)),
    ]);
    expect(readCertificationFile(png([["iTXt", packed]]))).toEqual(read);
    const token = `e30.${Buffer.from(json).toString("base64url")}.c2ln`;
    expect(readCertificationFile(bytes(token))).toEqual(read);
  });

  it("reads an Open Badges 3 credential and keeps a course apart", () => {
    const credential = {
      type: ["VerifiableCredential", "OpenBadgeCredential"],
      issuer: { name: "Example Academy" },
      validFrom: "2026-02-03T10:00:00Z",
      credentialSubject: { achievement: { name: "Tide Tables", achievementType: "Course" } },
    };
    expect(readCertificationFile(bytes(JSON.stringify(credential)))).toMatchObject({
      certifications: [{ kind: "course", name: "Tide Tables", issuedOn: "2026-02-03" }],
    });
  });

  it("reads LinkedIn's list, with other separators and encodings too", () => {
    const csv = [
      "Name,Url,Authority,Started On,Finished On,License Number",
      '"Harbour Data Engineer, Professional",https://badges.example/1,Example Cloud,Jul 2025,Jul 2027,AB-1',
      "Introduction to Tides,,Example Academy,2024,,",
      ",,Nobody,,,",
    ].join("\r\n");
    const expected = {
      origin: "linkedin",
      skipped: 1,
      certifications: [
        {
          kind: "certification",
          name: "Harbour Data Engineer, Professional",
          issuer: "Example Cloud",
          issuedOn: "2025-07",
          expiresOn: "2027-07",
          url: "https://badges.example/1",
          credentialId: "AB-1",
        },
        {
          kind: "course",
          name: "Introduction to Tides",
          issuer: "Example Academy",
          issuedOn: "2024",
        },
      ],
    };
    expect(readCertificationFile(bytes(`\uFEFF${csv}`))).toEqual(expected);
    const old = Buffer.from("Name;Authority;Started On\nVoile côtière;École;août 2023", "latin1");
    expect(readCertificationFile(new Uint8Array(old))).toMatchObject({
      certifications: [{ name: "Voile côtière", issuer: "École", issuedOn: "2023-08" }],
    });
  });

  it("says why a file cannot be read", () => {
    const problem = (content: string | Uint8Array) =>
      readCertificationFile(typeof content === "string" ? bytes(content) : content);
    expect(problem("%PDF-1.7")).toEqual({ problem: "pdf" });
    expect(problem("PK\u0003\u0004zip")).toEqual({ problem: "archive" });
    expect(problem(png([]))).toEqual({ problem: "image-without-badge" });
    expect(problem("https://badges.example/assertions/1")).toEqual({
      problem: "badge-details-elsewhere",
    });
    expect(problem(JSON.stringify({ ...assertion, badge: "https://badges.example/b" }))).toEqual({
      problem: "badge-details-elsewhere",
    });
    expect(problem(JSON.stringify({ ...assertion, revoked: true }))).toEqual({
      problem: "badge-revoked",
    });
    expect(problem("First Name,Last Name\nAda,Example")).toEqual({ problem: "unreadable" });
    expect(problem("{broken")).toEqual({ problem: "unreadable" });
    expect(problem("")).toEqual({ problem: "unreadable" });
  });

  it("drops an address that is not https and markup in a name", () => {
    const odd = {
      ...assertion,
      id: "javascript:alert(1)",
      badge: { name: "<b>Tide</b> Reader" },
    };
    const read = readCertificationFile(bytes(JSON.stringify(odd)));
    expect(read).toMatchObject({ certifications: [{ name: "b Tide /b Reader" }] });
    expect(JSON.stringify(read)).not.toContain("javascript");
  });

  it("keeps a date as exact as it is written", () => {
    for (const [written, kept] of [
      ["2025", "2025"],
      ["2025-07", "2025-07"],
      ["14 July 2025", "2025-07-14"],
      ["Jul 14, 2025", "2025-07-14"],
      ["juin 2025", "2025-06"],
      ["juil. 2025", "2025-07"],
      ["31 Feb 2025", undefined],
      ["soon", undefined],
      [1_752_451_200, "2025-07-14"],
    ] as const) {
      expect(certificationDate(written)).toBe(kept);
    }
  });
});
