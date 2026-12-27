import { ApiRequestError } from "@draft-loop/client-core/api-client";
import { describe, expect, it, vi } from "vitest";

import { refuse } from "./bridge-refusal.js";
import { createHostCall } from "./host-call.js";

describe("a call from the shared screens", () => {
  it("answers with the work's value and reports the success", async () => {
    const onSucceeded = vi.fn();
    const call = createHostCall({ onSucceeded });
    expect(await call("run.trace", async () => 1)).toBe(1);
    expect(onSucceeded).toHaveBeenCalledWith("run.trace");
  });

  it("passes the API's refusal to the shell and its message to the screen", async () => {
    const onRefusal = vi.fn();
    const onSucceeded = vi.fn();
    const refusal = new ApiRequestError(403, "plan_limit", "Your plan has no run left.");
    const call = createHostCall({ onRefusal, onSucceeded });
    await expect(
      call("run.trace", async () => {
        throw refusal;
      }),
    ).rejects.toMatchObject({
      name: "HostBridgeError",
      code: "permission-denied",
      message: "Your plan has no run left.",
    });
    expect(onRefusal).toHaveBeenCalledWith(refusal, "run.trace");
    expect(onSucceeded).not.toHaveBeenCalled();
  });

  it("keeps a refusal the web app makes itself away from the shell's panels", async () => {
    const onRefusal = vi.fn();
    await expect(
      createHostCall({ onRefusal })("run.trace", async () => refuse("Attach a file.")),
    ).rejects.toMatchObject({ code: "operation-failed", message: "Attach a file." });
    expect(onRefusal).not.toHaveBeenCalled();
  });
});
