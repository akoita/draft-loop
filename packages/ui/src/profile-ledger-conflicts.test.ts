import { describe, expect, it } from "vitest";

import { ledgerPartConflicts } from "./profile-ledger-conflicts.js";

// Fictional accomplishments only.
const entry = (
  id: string,
  action: string,
  extra: { part?: string; subjectId?: string; wrong?: boolean; stated?: boolean } = {},
) =>
  ({
    id,
    subjectId: extra.subjectId ?? "s",
    roleFactIds: [],
    action: { value: action },
    part: { value: extra.part ?? "owned", ...(extra.stated === true ? { stated: true } : {}) },
    skills: [],
    strength: "activity-only",
    ...(extra.wrong === true ? { review: { wrong: true } } : {}),
  }) as never;

const ids = (entries: readonly never[]) =>
  ledgerPartConflicts(entries).map((conflict) => conflict.entries.map(({ id }) => id));

describe("ledgerPartConflicts", () => {
  it("finds the same work listed with two different parts", () => {
    expect(
      ids([
        entry("a", "Built a batch administration interface for operators"),
        entry("b", "Evolved the batch administration interface", { part: "contributed" }),
        entry("c", "Ran the on-call rota", { part: "led" }),
      ]),
    ).toEqual([["a", "b"]]);
  });

  it("stays quiet when the parts agree, the role differs or an entry is marked wrong", () => {
    expect(
      ids([
        entry("a", "Built a batch administration interface"),
        entry("b", "Extended the batch administration interface in React"),
        entry("c", "Evolved the batch administration interface", {
          part: "contributed",
          subjectId: "other",
        }),
        entry("d", "Evolved the batch administration interface", {
          part: "contributed",
          wrong: true,
        }),
      ]),
    ).toEqual([]);
  });

  it("counts a group as answered once every part is in the candidate's own words", () => {
    const stated = { stated: true };
    expect(
      ids([
        entry("a", "Built a batch administration interface", stated),
        entry("b", "Evolved the batch administration interface", {
          part: "contributed",
          ...stated,
        }),
      ]),
    ).toEqual([]);
    expect(
      ids([
        entry("a", "Built a batch administration interface", stated),
        entry("b", "Evolved the batch administration interface", { part: "contributed" }),
      ]),
    ).toEqual([["a", "b"]]);
  });
});
