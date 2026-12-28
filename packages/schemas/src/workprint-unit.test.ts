import { describe, expect, it } from "vitest";

import { workJournalNoteFromWorkprintUnit, workprintUnitSchema } from "./workprint-unit.js";

// A synthetic unit; no real work.
const base = {
  schema_version: "workprint-unit-v1",
  id: "u_fixture_1",
  title: "Configured nightly backups for the Fernhill site",
  summary: "Nightly database backups now run and a restore was rehearsed end to end.",
  project: { name: "Fernhill bookings" },
  started_at: "2026-11-02T09:00:00Z",
  ended_at: "2026-11-02T17:00:00Z",
  outcome: "configured",
  skills: ["Postgres"],
  proof: [{ type: "command", ref: "restore check passed" }],
  contribution: { person: "Wrote the restore check." },
  review: { state: "edited" },
  redaction: { rules_version: "1", scanned_at: "2026-11-02T17:00:00Z", findings: 0 },
  created_at: "2026-11-02T17:00:00Z",
};

function map(overrides: Record<string, unknown> = {}) {
  return workJournalNoteFromWorkprintUnit(workprintUnitSchema.parse({ ...base, ...overrides }));
}

describe("workJournalNoteFromWorkprintUnit", () => {
  it("maps an edited unit to a one-day note with its proof", () => {
    const result = map();
    expect(result).toMatchObject({
      ok: true,
      note: {
        period: { start: "2026-11-02" },
        summary: `${base.summary}\n\nMy part: Wrote the restore check.`,
        verified_by: "A command succeeded: restore check passed",
        dedupe_key: "workprint:u_fixture_1",
      },
    });
  });

  it("links the pull requests the proof names by address, once each", () => {
    const url = "https://github.com/example-person/fernhill-bookings/pull/7";
    const result = map({
      outcome: "shipped",
      proof: [url, `${url} `, "#8", "http://git.example.test/pull/9"].map((ref) => ({
        type: "pull_request",
        ref,
      })),
    });
    expect(result).toMatchObject({ ok: true, note: { links: [{ kind: "pull-request", url }] } });
  });

  it("refuses a unit with session references or a path for a project", () => {
    expect(
      workprintUnitSchema.safeParse({ ...base, sources: [{ agent: "a", session_id: "s" }] })
        .success,
    ).toBe(false);
    expect(workprintUnitSchema.safeParse({ ...base, project: { name: "a/b" } }).success).toBe(
      false,
    );
  });

  it("skips units the journal would refuse, with a reason and no content", () => {
    expect(map({ redaction: { ...base.redaction, findings: 2 } })).toEqual({
      ok: false,
      reason: "its redaction scan found something to remove",
    });
    expect(map({ review: { state: "dropped" } })).toMatchObject({ ok: false });
    expect(map({ summary: "Too short.", contribution: { person: "Me." } })).toMatchObject({
      ok: false,
      reason: "the summary is too short; say more in Workprint's review",
    });
    expect(map({ skills: [" "] })).toMatchObject({ ok: false });
    expect(map({ proof: [{ type: "agent_trace", ref: "t" }] })).toEqual({
      ok: false,
      reason: "its proof does not say how the outcome was checked",
    });
  });
});
