import { describe, expect, it } from "vitest";
import { createLineCheck } from "./line-check.js";
import {
  type LineEdit,
  type LineReader,
  type LoopWriter,
  runWritingLoop,
  type WriterTurn,
} from "./writing-loop.js";

// An invented career.
const evidence = [
  {
    id: "p1",
    text: "Led the billing migration at Northwind for a team of four. 1,250,000 invoices moved in March 2021.",
  },
  { id: "p2", text: "Wrote the pricing service in Kotlin, used by the sales analysts." },
];

const line = (id: string, text: string, sources: readonly string[]): LineEdit => ({
  op: "write",
  id,
  text,
  sources,
});

const trusting: LineReader = { read: async () => new Map() };

/** Answers each turn from a list, and keeps what it was shown. */
function scripted(turns: readonly (readonly LineEdit[])[]) {
  const seen: WriterTurn[] = [];
  const writer: LoopWriter = {
    next: async (turn) => {
      seen.push(turn);
      return turns[turn.turn - 1] ?? [];
    },
  };
  return { writer, seen };
}

describe("line check", () => {
  const check = createLineCheck(evidence);

  it("accepts a true French line drawn from English evidence", () => {
    const { refused, questions } = check({
      text: "Pilotage de la migration de facturation : 1 250 000 factures en mars 2021, équipe de quatre personnes.",
      sources: ["p1"],
    });
    expect(refused).toEqual([]);
    expect(questions).toEqual([]);
  });

  it("refuses a figure that is nowhere in the evidence, and says which", () => {
    const { refused } = check({ text: "Moved 1,350,000 invoices.", sources: ["p1"] });
    expect(refused).toMatchObject([{ kind: "number", value: "1,350,000" }]);
  });

  it("asks a reader about a name the evidence does not hold", () => {
    const { refused, questions } = check({
      text: "Led the billing migration at Contoso.",
      sources: ["p1"],
    });
    expect(refused).toEqual([]);
    expect(questions).toMatchObject([{ kind: "name", value: "Contoso" }]);
  });

  it("refuses a line that cites no passage", () => {
    expect(check({ text: "Led the migration.", sources: ["p9"] }).refused).toMatchObject([
      { kind: "no-source" },
    ]);
  });
});

describe("writing loop", () => {
  it("shows the writer why a line was refused, and keeps its own correction", async () => {
    const { writer, seen } = scripted([
      [line("a", "Moved 1,350,000 invoices.", ["p1"])],
      [line("a", "Moved 1,250,000 invoices.", ["p1"])],
    ]);
    const result = await runWritingLoop({ evidence, writer, reader: trusting, maxTurns: 4 });

    expect(seen[1]?.refused[0]?.reasons[0]?.message).toContain("1,350,000");
    expect(result.lines.map(({ text }) => text)).toEqual(["Moved 1,250,000 invoices."]);
    expect(result).toMatchObject({ refused: [], stopped: "writer-done", turns: 2 });
  });

  it("keeps the last accepted version and reports a line that is never corrected", async () => {
    const wrong = line("a", "Moved 9,999,999 invoices.", ["p1"]);
    const { writer } = scripted([
      [line("a", "Led the billing migration.", ["p1"])],
      [wrong],
      [wrong],
    ]);
    const result = await runWritingLoop({ evidence, writer, reader: trusting, maxTurns: 3 });

    expect(result.lines.map(({ text }) => text)).toEqual(["Led the billing migration."]);
    expect(result.refused).toHaveLength(1);
    expect(result.stopped).toBe("turn-limit");
  });

  it("holds back a line whose meaning the reader refuses", async () => {
    const { writer } = scripted([[line("b", "Founded the sales team.", ["p2"])]]);
    const reader: LineReader = {
      read: async (lines) =>
        new Map(
          lines.map(({ line: { id } }) => [
            id,
            [
              {
                kind: "meaning",
                value: "Founded",
                message: "The passage says wrote, not founded.",
              },
            ],
          ]),
        ),
    };
    const result = await runWritingLoop({ evidence, writer, reader, maxTurns: 1 });

    expect(result.lines).toEqual([]);
    expect(result.refused[0]?.reasons[0]?.kind).toBe("meaning");
  });

  it("removes a line and places a new one after another", async () => {
    const { writer } = scripted([
      [
        line("a", "Led the billing migration.", ["p1"]),
        line("b", "Wrote the pricing service in Kotlin.", ["p2"]),
      ],
      [
        { op: "remove", id: "b" },
        { op: "write", id: "c", after: "a", text: "Wrote a Kotlin service.", sources: ["p2"] },
      ],
    ]);
    const result = await runWritingLoop({ evidence, writer, reader: trusting, maxTurns: 5 });
    expect(result.lines.map(({ id }) => id)).toEqual(["a", "c"]);
  });
});
