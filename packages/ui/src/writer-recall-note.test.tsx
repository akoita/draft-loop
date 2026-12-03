import { describe, expect, it } from "vitest";
import { type WriterRecallView, writerRecallSentence } from "./writer-recall-note.js";

const view: WriterRecallView = {
  authorModelId: "writer-a",
  criticModelId: "critic-a",
  rounds: 1,
  date: "2026-10-30",
  recalled: 9,
  total: 34,
  recallPercent: 26,
  barPercent: 85,
  differs: [],
  alternativeAuthorModelIds: [],
};

describe("writerRecallSentence", () => {
  it("names what was evaluated, when and the result, and no other writer", () => {
    expect(writerRecallSentence(view)).toBe(
      "In a recorded evaluation on 30 Oct 2026, a CV written by writer-a (critic critic-a, 1 round) stated 9 of 34 reference accomplishments (26%). The bar is 85%.",
    );
  });

  it("says when the running configuration differs from the evaluated one", () => {
    expect(writerRecallSentence({ ...view, differs: ["critic"] })).toContain(
      "This run uses a different critic, so its result may differ.",
    );
    expect(writerRecallSentence({ ...view, differs: ["rounds"] })).toContain(
      "a different number of rounds",
    );
    expect(writerRecallSentence({ ...view, differs: ["critic", "rounds"] })).toContain(
      "a different critic and number of rounds",
    );
  });

  it("names another writer only when the records hold one that met the bar", () => {
    expect(writerRecallSentence({ ...view, alternativeAuthorModelIds: ["writer-b"] })).toContain(
      "A recorded evaluation met the bar with this writer: writer-b.",
    );
  });
});
