import { describe, expect, it } from "vitest";
import { reviewChord } from "./review-chords.js";

const press = (
  code: string,
  modifiers: Partial<Record<"alt" | "ctrl" | "meta" | "shift", boolean>>,
) => ({
  code,
  altKey: modifiers.alt ?? false,
  ctrlKey: modifiers.ctrl ?? false,
  metaKey: modifiers.meta ?? false,
  shiftKey: modifiers.shift ?? false,
});

describe("reviewChord", () => {
  it("maps Alt chords by physical key, so Option chords work on a Mac", () => {
    expect(reviewChord(press("KeyA", { alt: true }))).toBe("approve");
    expect(reviewChord(press("KeyR", { alt: true }))).toBe("revision");
    expect(reviewChord(press("KeyE", { alt: true }))).toBe("export");
    expect(reviewChord(press("KeyP", { alt: true }))).toBe("preview");
  });

  it("leaves Cmd chords to the browser: select all never approves", () => {
    expect(reviewChord(press("KeyA", { meta: true }))).toBeNull();
    expect(reviewChord(press("KeyR", { meta: true }))).toBeNull();
    expect(reviewChord(press("KeyP", { meta: true }))).toBeNull();
    expect(reviewChord(press("KeyA", { alt: true, meta: true }))).toBeNull();
  });

  it("ignores AltGr, Shift and unmapped keys", () => {
    expect(reviewChord(press("KeyE", { alt: true, ctrl: true }))).toBeNull();
    expect(reviewChord(press("KeyA", { alt: true, shift: true }))).toBeNull();
    expect(reviewChord(press("KeyQ", { alt: true }))).toBeNull();
    expect(reviewChord(press("KeyA", {}))).toBeNull();
  });
});
