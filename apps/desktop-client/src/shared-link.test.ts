import { describe, expect, it } from "vitest";

import { readSharedLink } from "./shared-link.js";

const token = "A".repeat(43);
const known = ["https://draftloop.example", "http://127.0.0.1:8080"];

describe("readSharedLink", () => {
  it("opens a link to a server the person already uses", () => {
    expect(readSharedLink(` https://draftloop.example/#shared=${token}\n`, known)).toEqual({
      kind: "open",
      origin: "https://draftloop.example",
      fragment: `#shared=${token}`,
    });
  });

  it("names a server the person does not use yet instead of opening it", () => {
    expect(readSharedLink(`https://other.example/#shared=${token}`, known)).toEqual({
      kind: "unknown-server",
      origin: "https://other.example",
    });
  });

  it("refuses anything else", () => {
    for (const copied of [
      "",
      "hello",
      "https://draftloop.example/",
      "https://draftloop.example/#shared=short",
      `https://draftloop.example/#shared=${token}&invite=code`,
      `https://draftloop.example/path#shared=${token}`,
      `https://user:pass@draftloop.example/#shared=${token}`,
      `http://draftloop.example/#shared=${token}`,
      `file:///#shared=${token}`,
    ])
      expect(readSharedLink(copied, known)).toEqual({ kind: "not-a-link" });
  });
});
