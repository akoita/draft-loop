import { describe, expect, it } from "vitest";

import { ArtifactHistoryError } from "./local-artifact-history.js";
import { historySaveFailure, saveRunHistory } from "./run-history-save.js";

const noWait = { delaysMs: [0, 0], sleep: async () => undefined };

function recorder() {
  const lines: string[] = [];
  return { lines, io: { write: (line: string) => lines.push(line) } };
}

describe("saving a run's history (#3953)", () => {
  it("tries a refused save again and writes nothing when it then succeeds", async () => {
    const { lines, io } = recorder();
    let calls = 0;

    await saveRunHistory(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error("connection refused");
      },
      io,
      noWait,
    );

    expect(calls).toBe(3);
    expect(lines).toEqual([]);
  });

  it("names the check an inconsistent history failed, without retrying, and rethrows", async () => {
    const { lines, io } = recorder();
    let calls = 0;
    const refused = new ArtifactHistoryError("parent-version");

    await expect(
      saveRunHistory(
        async () => {
          calls += 1;
          throw refused;
        },
        io,
        noWait,
      ),
    ).rejects.toBe(refused);

    expect(calls).toBe(1);
    expect(lines).toEqual(["Run history not saved: inconsistent history (parent-version)."]);
  });

  it("names only the error's class when every attempt fails", async () => {
    const { lines, io } = recorder();

    await expect(
      saveRunHistory(
        async () => {
          throw new TypeError("candidate text must never reach the log");
        },
        io,
        noWait,
      ),
    ).rejects.toThrow(TypeError);

    expect(lines).toEqual(["Run history not saved: TypeError."]);
    expect(historySaveFailure("not an error")).toBe("unknown");
  });
});
