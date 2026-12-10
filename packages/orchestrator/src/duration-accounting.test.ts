import { describe, expect, it } from "vitest";

import {
  activateDurationAccounting,
  createDurationAccounting,
  currentActiveDurationMs,
  inspectDurationAccounting,
  retakeDurationAccounting,
  settleDurationAccounting,
  settleDurationAccountingFromOutside,
  unheldRunAfterMs,
} from "./duration-accounting.js";

const startedAt = "2026-08-12T10:00:00.000Z";
const at250 = "2026-08-12T10:00:00.250Z";
const at1000 = "2026-08-12T10:00:01.000Z";

describe("duration accounting", () => {
  it("starts a new run as active at its start timestamp", () => {
    expect(createDurationAccounting(startedAt)).toEqual({
      activeDurationMs: 0,
      activeSince: startedAt,
    });
    expect(currentActiveDurationMs(createDurationAccounting(startedAt), startedAt, at250)).toBe(
      250,
    );
  });

  it("settles active time and excludes a subsequent human-wait interval", () => {
    const settled = settleDurationAccounting(createDurationAccounting(startedAt), startedAt, at250);
    expect(settled).toEqual({ activeDurationMs: 250, activeSince: null });
    expect(currentActiveDurationMs(settled, startedAt, at1000)).toBe(250);
  });

  it("resumes from a settled segment without resetting accumulated time", () => {
    const settled = { activeDurationMs: 250, activeSince: null };
    const resumed = activateDurationAccounting(settled, startedAt, at1000);
    expect(resumed).toEqual({ activeDurationMs: 250, activeSince: at1000 });
    expect(currentActiveDurationMs(resumed, startedAt, at1000)).toBe(250);
    expect(currentActiveDurationMs(resumed, startedAt, "2026-08-12T10:00:01.100Z")).toBe(350);
  });

  it("clamps clock regressions rather than subtracting active time", () => {
    const accounting = { activeDurationMs: 250, activeSince: at1000 };
    expect(currentActiveDurationMs(accounting, startedAt, at250)).toBe(250);
    expect(settleDurationAccounting(accounting, startedAt, at250)).toEqual({
      activeDurationMs: 250,
      activeSince: null,
    });
  });

  it("uses conservative wall time for legacy snapshots and migrates it", () => {
    expect(inspectDurationAccounting(undefined, startedAt, at250)).toEqual({
      valid: true,
      legacy: true,
      activeDurationMs: 250,
    });
    expect(settleDurationAccounting(undefined, startedAt, at250)).toEqual({
      activeDurationMs: 250,
      activeSince: null,
    });
    expect(activateDurationAccounting(undefined, startedAt, at1000)).toEqual({
      activeDurationMs: 1000,
      activeSince: at1000,
    });
  });

  it("marks malformed persisted accounting invalid and throws on use", () => {
    const malformed = { activeDurationMs: -1, activeSince: null };
    expect(inspectDurationAccounting(malformed, startedAt, at250)).toMatchObject({
      valid: false,
      legacy: false,
    });
    expect(() => currentActiveDurationMs(malformed, startedAt, at250)).toThrow(/invalid/i);
    expect(() => settleDurationAccounting(malformed, startedAt, at250)).toThrow(/invalid/i);
    expect(() => activateDurationAccounting(malformed, startedAt, at250)).toThrow(/invalid/i);
  });

  it("ends the active segment at the last save when a run is taken back", () => {
    const active = { activeDurationMs: 100, activeSince: startedAt };
    expect(retakeDurationAccounting(active, at250, "2026-08-12T11:00:00.000Z")).toEqual({
      activeDurationMs: 350,
      activeSince: "2026-08-12T11:00:00.000Z",
    });
    // A save older than the segment drops nothing and adds nothing.
    expect(retakeDurationAccounting({ ...active, activeSince: at1000 }, at250, at1000)).toEqual({
      activeDurationMs: 100,
      activeSince: at1000,
    });
  });

  it("leaves settled and malformed accounting as it is when a run is taken back", () => {
    const settled = { activeDurationMs: 100, activeSince: null };
    expect(retakeDurationAccounting(settled, at250, at1000)).toBe(settled);
    const malformed = { activeDurationMs: -1, activeSince: startedAt };
    expect(retakeDurationAccounting(malformed, at250, at1000)).toBe(malformed);
  });

  it("ends the active segment at the last save when a person stops a run nobody held", () => {
    const active = { activeDurationMs: 100, activeSince: startedAt };
    // Saved 250 ms into the segment, stopped two hours later: the two hours are a wait.
    expect(
      settleDurationAccountingFromOutside(active, startedAt, at250, "2026-08-12T12:00:00.250Z"),
    ).toEqual({ activeDurationMs: 350, activeSince: null });
    // A save older than the segment adds nothing.
    expect(
      settleDurationAccountingFromOutside(
        { ...active, activeSince: at1000 },
        startedAt,
        at250,
        "2026-08-12T12:00:00.000Z",
      ),
    ).toEqual({ activeDurationMs: 100, activeSince: null });
  });

  it("counts the time up to the stop when the run was saved recently", () => {
    const active = { activeDurationMs: 100, activeSince: startedAt };
    const atLimit = new Date(Date.parse(at250) + unheldRunAfterMs).toISOString();
    expect(settleDurationAccountingFromOutside(active, startedAt, at250, at1000)).toEqual({
      activeDurationMs: 1100,
      activeSince: null,
    });
    expect(settleDurationAccountingFromOutside(active, startedAt, at250, atLimit)).toEqual({
      activeDurationMs: 100 + 250 + unheldRunAfterMs,
      activeSince: null,
    });
  });

  it("settles settled, legacy and malformed accounting as before when stopped from outside", () => {
    const late = "2026-08-12T12:00:00.000Z";
    expect(
      settleDurationAccountingFromOutside(
        { activeDurationMs: 100, activeSince: null },
        startedAt,
        at250,
        late,
      ),
    ).toEqual({ activeDurationMs: 100, activeSince: null });
    expect(settleDurationAccountingFromOutside(undefined, startedAt, at250, at1000)).toEqual({
      activeDurationMs: 1000,
      activeSince: null,
    });
    expect(() =>
      settleDurationAccountingFromOutside(
        { activeDurationMs: -1, activeSince: startedAt },
        startedAt,
        at250,
        late,
      ),
    ).toThrow("The persisted duration accounting is invalid.");
  });
});
