import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultDraftLoopDataRoot } from "./user-data-root.js";

describe("per-user DraftLoop data directory", () => {
  it("follows each platform's convention", () => {
    expect(defaultDraftLoopDataRoot({ env: {}, platform: "linux", homedir: "/home/u" })).toBe(
      join("/home/u", ".local", "share", "draft-loop"),
    );
    expect(
      defaultDraftLoopDataRoot({
        env: { LOCALAPPDATA: "/local" },
        platform: "win32",
        homedir: "/Users/u",
      }),
    ).toBe(join("/local", "DraftLoop"));
    expect(defaultDraftLoopDataRoot({ env: {}, platform: "darwin", homedir: "/Users/u" })).toBe(
      join("/Users/u", "Library", "Application Support", "DraftLoop"),
    );
  });
});
