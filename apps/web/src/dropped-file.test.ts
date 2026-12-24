import { describe, expect, it, vi } from "vitest";
import { createDroppedFile } from "./dropped-file.js";

describe("a file dropped on the Career evidence card", () => {
  it("goes to the next import once, then the picker opens again", async () => {
    const picked = new File(["picked"], "picked.md");
    const picker = vi.fn(async () => picked);
    const dropped = createDroppedFile(picker);
    const file = new File(["dropped"], "dropped.md");

    dropped.offer(file);
    expect(await dropped.pickFile(".md")).toBe(file);
    expect(picker).not.toHaveBeenCalled();
    expect(await dropped.pickFile(".md")).toBe(picked);
    expect(picker).toHaveBeenCalledWith(".md");
  });

  it("is forgotten when the import never took it", async () => {
    const picker = vi.fn(async () => undefined);
    const dropped = createDroppedFile(picker);
    dropped.offer(new File(["dropped"], "dropped.md"));
    dropped.offer(null);
    expect(await dropped.pickFile(".md")).toBeUndefined();
    expect(picker).toHaveBeenCalledTimes(1);
  });
});
