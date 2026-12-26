import { describe, expect, it } from "vitest";

import { createMemoryPassageVectorStore } from "./passage-vectors.js";
import { expectPassageVectorStore } from "./passage-vectors-conformance.js";

describe("the in-memory passage vector store", () => {
  it("keeps the store contract", async () => {
    await expectPassageVectorStore(createMemoryPassageVectorStore());
    expect.hasAssertions();
  });
});
