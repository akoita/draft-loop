import { accomplishmentLedgerProfileNotReviewedMessage } from "@draft-loop/application";
import type { LedgerBuildJob } from "@draft-loop/run-queue";
import { describe, expect, it, vi } from "vitest";

import {
  createLedgerBuildHandler,
  defaultLedgerBuildSpendCapUsd,
  type LedgerBuildHandlerOptions,
  ledgerBuildSpendCapUsd,
} from "./ledger-build-handler.js";

const job: LedgerBuildJob = {
  tenantId: "tenant-1",
  workspaceId: "workspace-1",
  profileId: "profile-1",
  profileVersion: 2,
};

const version = (number: number, status: "draft" | "reviewed") => ({
  workspaceId: "workspace-1",
  checksum: "a".repeat(64),
  profile: { id: "profile-1", version: number, status, facts: [] },
});

function handler(
  overrides: Partial<LedgerBuildHandlerOptions> = {},
  service: {
    versions?: readonly ReturnType<typeof version>[];
    build?: () => Promise<unknown>;
  } = {},
) {
  const build = vi.fn(
    service.build ?? (async () => ({ ledger: { entries: [{}, {}] }, built: true })),
  );
  const outcomes: unknown[] = [];
  const handle = createLedgerBuildHandler({
    serviceFor: () =>
      ({
        buildAccomplishmentLedger: build,
        listCanonicalCandidateProfileVersions: async () =>
          service.versions ?? [version(1, "reviewed"), version(2, "reviewed"), version(3, "draft")],
      }) as never,
    workspaceRoot: () => "/tenants/tenant-1/workspaces/workspace-1",
    allowProviderData: true,
    usage: () => ({ calls: 3, estimatedUsd: 0.02 }),
    onOutcome: (_job, outcome, detail) => outcomes.push({ outcome, ...detail }),
    ...overrides,
  });
  return { handle, build, outcomes };
}

describe("ledger build handler", () => {
  it("builds the newest reviewed version and logs counts only", async () => {
    const { handle, build, outcomes } = handler();
    expect(await handle(job)).toBe("built");
    expect(build).toHaveBeenCalledWith({
      root: "/tenants/tenant-1/workspaces/workspace-1",
      profileId: "profile-1",
      allowProviderData: true,
      signal: expect.any(AbortSignal),
    });
    expect(outcomes).toEqual([{ outcome: "built", entries: 2, calls: 3, estimatedUsd: 0.02 }]);
  });

  it("keeps a version that already has its ledger", async () => {
    const { handle } = handler(
      {},
      { build: async () => ({ ledger: { entries: [] }, built: false }) },
    );
    expect(await handle(job)).toBe("kept");
  });

  it.each([
    ["record-erased", { recordErased: async () => true }],
    ["consent-required", { consentFor: async () => false }],
    ["paused", { modelCallsPaused: async () => true }],
    ["over-limit", { spendCapUsd: 0 }],
  ] as const)("ends as %s before any provider call", async (outcome, overrides) => {
    const { handle, build } = handler(overrides);
    expect(await handle(job)).toBe(outcome);
    expect(build).not.toHaveBeenCalled();
  });

  it("leaves an older version to the newer version's job", async () => {
    const { handle, build } = handler(
      {},
      { versions: [version(2, "reviewed"), version(4, "reviewed")] },
    );
    expect(await handle(job)).toBe("superseded");
    expect(build).not.toHaveBeenCalled();
  });

  it("ends without a build when no version is reviewed", async () => {
    const { handle, build } = handler({}, { versions: [version(2, "draft")] });
    expect(await handle(job)).toBe("not-reviewed");
    expect(build).not.toHaveBeenCalled();
  });

  it("maps a lost review to not-reviewed and rethrows provider failures for a retry", async () => {
    const lost = handler(
      {},
      {
        build: async () => {
          throw new Error(accomplishmentLedgerProfileNotReviewedMessage);
        },
      },
    );
    expect(await lost.handle(job)).toBe("not-reviewed");
    const failing = handler(
      {},
      {
        build: async () => {
          throw new Error("provider unavailable");
        },
      },
    );
    await expect(failing.handle(job)).rejects.toThrow("provider unavailable");
  });
});

/** A build that makes one "call" every 5 ms until its signal stops it, like the derivation. */
function stoppableBuild(spent: { usd: number }) {
  return async ({ signal }: { signal?: AbortSignal }) => {
    for (let call = 0; call < 200; call += 1) {
      signal?.throwIfAborted();
      spent.usd += 0.5;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return { ledger: { entries: [] }, built: true };
  };
}

describe("ledger build spend cap (#3626)", () => {
  it("stops a running build once it spent its cap, without a retry", async () => {
    const spent = { usd: 0 };
    const { handle } = handler(
      { spendCapUsd: 2, checkIntervalMs: 1, usage: () => ({ calls: 1, estimatedUsd: spent.usd }) },
      { build: stoppableBuild(spent) as never },
    );
    expect(await handle(job)).toBe("over-limit");
    expect(spent.usd).toBeLessThan(10);
  });

  it("stops a running build once model calls are paused", async () => {
    const spent = { usd: 0 };
    let paused = false;
    setTimeout(() => {
      paused = true;
    }, 15);
    const { handle } = handler(
      { checkIntervalMs: 1, modelCallsPaused: async () => paused },
      { build: stoppableBuild(spent) as never },
    );
    expect(await handle(job)).toBe("paused");
    expect(spent.usd).toBeLessThan(100);
  });

  it("reads the deployment's cap and never falls back to no cap", () => {
    expect(ledgerBuildSpendCapUsd({})).toBe(defaultLedgerBuildSpendCapUsd);
    expect(ledgerBuildSpendCapUsd({ DRAFT_LOOP_LEDGER_BUILD_CAP_USD: "5" })).toBe(5);
    expect(ledgerBuildSpendCapUsd({ DRAFT_LOOP_LEDGER_BUILD_CAP_USD: "0" })).toBe(0);
    expect(ledgerBuildSpendCapUsd({ DRAFT_LOOP_LEDGER_BUILD_CAP_USD: "lots" })).toBe(
      defaultLedgerBuildSpendCapUsd,
    );
  });
});
