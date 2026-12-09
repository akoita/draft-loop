import { describe, expect, it } from "vitest";
import { proposalPositionsWithinRoom } from "./accomplishment-ledger-room.js";

describe("room left in a full accomplishment ledger (#3720)", () => {
  it("keeps every proposal when there is room", () => {
    expect([...proposalPositionsWithinRoom([1, 1, 2], 3)]).toEqual([0, 1, 2]);
  });

  it("shares the room between subjects instead of filling it with the first ones", () => {
    const chosen = proposalPositionsWithinRoom([1, 1, 1, 1, 2, 2, 3], 4);
    expect([...chosen].sort((a, b) => a - b)).toEqual([0, 1, 4, 6]);
  });

  it("keeps nothing when the ledger is full", () => {
    expect(proposalPositionsWithinRoom([1, 2], 0).size).toBe(0);
  });
});
