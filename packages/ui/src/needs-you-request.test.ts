import { describe, expect, it, vi } from "vitest";

import { onNeedsYouRequest, requestNeedsYou } from "./needs-you-request.js";

describe("asking for the Needs you filter", () => {
  it("reaches a list while it listens, and nobody once it stopped", () => {
    const listener = vi.fn();
    requestNeedsYou();
    const stop = onNeedsYouRequest(listener);
    requestNeedsYou();
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    requestNeedsYou();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
