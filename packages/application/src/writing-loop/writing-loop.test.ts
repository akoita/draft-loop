import { describe, expect, it } from "vitest";

import type { LineReason } from "./line-check.js";
import {
  emptyDraft,
  type LineEdit,
  type WriterEdits,
  withEdit,
  withSections,
} from "./line-format.js";
import { type LineToRead, runWritingLoop, type WriterTurn } from "./writing-loop.js";

// An invented career.
const evidence = [
  {
    id: "p1",
    text: "Led the billing migration at Northwind for a team of four. 1,250,000 invoices moved in March 2021.",
  },
  { id: "p2", text: "Wrote the pricing service in Kotlin, used by the sales analysts." },
];

const line = (id: string, text: string, sources: readonly string[], after = ""): LineEdit => ({
  id,
  section: "S1",
  after,
  type: "bullet",
  text,
  sources,
});
const experience = [{ id: "S1", title: "Experience", kind: "experience" as const }];
const edits = (lines: readonly LineEdit[], rest: Partial<WriterEdits> = {}): WriterEdits => ({
  sections: experience,
  lines,
  remove: [],
  answers: [],
  ...rest,
});
const nothing: WriterEdits = { sections: [], lines: [], remove: [], answers: [] };
const stands = async (lines: readonly LineToRead[]) =>
  new Map(lines.map(({ line: { id } }) => [id, [] as readonly LineReason[]]));

/** Runs the loop over scripted turns, and keeps what the writer was shown. */
async function loop(
  turns: readonly (WriterEdits | Error)[],
  options: Partial<Parameters<typeof runWritingLoop>[0]> = {},
) {
  const seen: WriterTurn[] = [];
  const result = await runWritingLoop({
    evidence,
    read: stands,
    review: () => [],
    keepAfter: () => true,
    write: async (turn) => {
      seen.push(turn);
      const answer = turns[turn.turn - 1] ?? nothing;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    ...options,
  });
  const texts = result.draft.slots.flatMap((slot) => (slot.line ? [slot.line.text] : []));
  return { result, seen, texts };
}

const good = line("a", "Led the billing migration.", ["p1"]);
const wrong = line("a", "Moved 9,999,999 invoices.", ["p1"]);
const found = (value: string): LineReason => ({
  kind: "meaning",
  value,
  message: "The passage says wrote, not founded.",
});

describe("the writing loop", () => {
  it("shows the writer why a line was refused, and keeps its own correction", async () => {
    const { result, seen, texts } = await loop([
      edits([wrong]),
      edits([line("a", "Moved 1,250,000 invoices.", ["p1"])]),
    ]);
    expect(seen[1]?.draft.slots[0]?.refused?.reasons[0]?.message).toContain("9,999,999");
    expect(texts).toEqual(["Moved 1,250,000 invoices."]);
    expect(result).toMatchObject({ refused: [], unread: [], stopped: "writer-done", turns: 3 });
  });

  it("keeps the last accepted version and reports a line that is never corrected", async () => {
    const { result, texts } = await loop([edits([good]), edits([wrong]), edits([wrong])], {
      maxTurns: 3,
    });
    expect(texts).toEqual(["Led the billing migration."]);
    expect(result.refused).toHaveLength(1);
    expect(result.stopped).toBe("turn-limit");
  });

  it("holds back a line whose meaning the reader refuses", async () => {
    const { result, texts } = await loop([edits([line("b", "Founded the sales team.", ["p2"])])], {
      maxTurns: 1,
      read: async () => new Map([["b", [found("Founded")]]]),
    });
    expect(texts).toEqual([]);
    expect(result.refused[0]?.reasons[0]?.kind).toBe("meaning");
  });

  it("refuses a line that names no section or a passage that does not exist", async () => {
    const { result } = await loop(
      [edits([{ ...good, section: "S9" }, line("b", "Wrote a Kotlin service.", ["p2", "p9"])])],
      { maxTurns: 1 },
    );
    expect(result.refused.map(({ reasons }) => reasons.map(({ kind }) => kind))).toEqual([
      ["place"],
      ["no-source"],
    ]);
  });

  it("gives the writer one clean reading, then stops when its changes stand", async () => {
    const { result, seen } = await loop([
      edits([good]),
      edits([line("b", "Wrote a Kotlin service.", ["p2"])]),
      edits([line("b", "Wrote the pricing service in Kotlin.", ["p2"])]),
    ]);
    expect(seen).toHaveLength(2);
    expect(result).toMatchObject({ stopped: "settled", turns: 2 });
  });

  it("goes on while the CV as a whole has a fault", async () => {
    const { seen, result } = await loop([edits([good]), nothing], {
      review: () => ["The CV prints on 3 pages and the target is 2."],
    });
    expect(seen[1]?.notes).toHaveLength(1);
    expect(result.stopped).toBe("writer-done");
  });

  it("asks again about a line the reader did not answer for, and takes it out if it is false", async () => {
    let reading = 0;
    const { result, texts } = await loop(
      [edits([good, line("b", "Founded the sales team.", ["p2"])]), edits([], { remove: ["x"] })],
      {
        maxTurns: 2,
        read: async (lines) => {
          reading += 1;
          if (reading === 1) return new Map([["a", []]]);
          expect(lines.map((entry) => entry.line.id)).toEqual(["b"]);
          return new Map([["b", [found("Founded")]]]);
        },
      },
    );
    expect(texts).toEqual(["Led the billing migration."]);
    expect(result.refused[0]?.line.id).toBe("b");
  });

  it("reports the lines no reader compared when the reader is down", async () => {
    const { result, texts } = await loop([edits([good])], {
      read: async () => {
        throw new Error("unavailable");
      },
    });
    expect(texts).toHaveLength(1);
    expect(result.unread.map(({ id }) => id)).toEqual(["a"]);
  });

  it("keeps the CV written so far when a later turn fails, and fails without one", async () => {
    const { result, texts } = await loop([edits([good]), new Error("overloaded")]);
    expect(result.stopped).toBe("interrupted");
    expect(texts).toHaveLength(1);
    await expect(loop([new Error("overloaded")])).rejects.toThrow("overloaded");
    await expect(
      loop([edits([good]), new Error("cancelled")], { keepAfter: () => false }),
    ).rejects.toThrow("cancelled");
  });

  it("starts a revision from the CV as it stands", async () => {
    const draft = withEdit(withSections(emptyDraft, experience), good);
    const { texts } = await loop(
      [edits([line("b", "Wrote a Kotlin service.", ["p2"], "S1")], { sections: [] })],
      { draft },
    );
    expect(texts).toEqual(["Wrote a Kotlin service.", "Led the billing migration."]);
  });

  it("adds a forgotten citation for the reader to judge, only when asked to", async () => {
    const twoPassages = [
      { id: "h1", text: "### Northwind — Billing Lead" },
      { id: "p1", text: "Moved the invoices to the new system.", under: ["h1"] },
      { id: "p2", text: "The move cut errors by 40%.", under: ["h1"] },
    ];
    const text = "Moved the invoices, with 40% fewer errors.";
    const read: LineToRead[] = [];
    const run = (citeFound: boolean) =>
      loop([edits([line("l1", text, ["p1"])])], {
        evidence: twoPassages,
        citeFound,
        read: async (lines) => {
          read.push(...lines);
          return stands(lines);
        },
      });

    const without = await run(false);
    const added = await run(true);

    expect(without.result.draft.slots[0]?.line?.sources).toEqual(["p1"]);
    expect(added.result.draft.slots[0]?.line).toMatchObject({ text, sources: ["p1", "p2"] });
    expect(read[1]?.passages.map(({ id }) => id)).toEqual(["h1", "p1", "p2"]);
    expect(read[1]?.questions).toMatchObject([
      { message: expect.stringContaining("A program added p2 to the sources") },
    ]);
  });
});
