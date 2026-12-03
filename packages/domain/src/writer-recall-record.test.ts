import { describe, expect, it } from "vitest";
import {
  type WriterRecallRecord,
  writerRecallNote,
  writerRecallRecords,
} from "./writer-recall-record.js";

const low: WriterRecallRecord = {
  authorModelId: "writer-a",
  criticModelId: "critic-a",
  rounds: 1,
  date: "2026-01-01",
  reference: "F",
  recalled: 9,
  total: 34,
};

describe("writerRecallNote", () => {
  it("marks a writer whose latest record is below the bar, with the evaluated configuration", () => {
    expect(
      writerRecallNote({ authorModelId: "writer-a", criticModelId: "critic-a", rounds: 1 }, [low]),
    ).toEqual({
      record: low,
      barPercent: 85,
      recallPercent: 26,
      differs: [],
      alternativeAuthorModelIds: [],
    });
  });

  it("says how the running configuration differs from the evaluated one", () => {
    expect(
      writerRecallNote({ authorModelId: "writer-a", criticModelId: "critic-b", rounds: 3 }, [low])
        ?.differs,
    ).toEqual(["critic", "rounds"]);
    expect(writerRecallNote({ authorModelId: "writer-a" }, [low])?.differs).toEqual([]);
  });

  it("has no note for a writer without a record or whose latest record meets the bar", () => {
    const met = { ...low, date: "2026-02-01", recalled: 30 };
    expect(writerRecallNote({ authorModelId: "writer-b" }, [low])).toBeUndefined();
    expect(writerRecallNote({ authorModelId: "writer-a" }, [low, met])).toBeUndefined();
  });

  it("names another writer only when its own record meets the bar", () => {
    const other = { ...low, authorModelId: "writer-b", recalled: 29 };
    expect(
      writerRecallNote({ authorModelId: "writer-a" }, [low, other])?.alternativeAuthorModelIds,
    ).toEqual(["writer-b"]);
    expect(
      writerRecallNote({ authorModelId: "writer-a" }, [low, { ...other, recalled: 28 }])
        ?.alternativeAuthorModelIds,
    ).toEqual([]);
  });

  it("records the parity page's lowest-cost writer row, and no writer at the bar yet", () => {
    const note = writerRecallNote({ authorModelId: "claude-haiku-5-5" });
    expect(note?.record).toMatchObject({ date: "2026-10-30", recalled: 9, total: 34 });
    expect(note?.alternativeAuthorModelIds).toEqual([]);
    expect(writerRecallRecords.every(({ recalled, total }) => recalled <= total)).toBe(true);
  });
});
