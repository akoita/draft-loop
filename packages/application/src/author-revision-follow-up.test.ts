import { beforeEach, describe, expect, it, vi } from "vitest";

const buildPatchedRevision = vi.fn();
vi.mock("./author-targeted-revision.js", () => ({
  buildPatchedRevision: (...args: unknown[]) => buildPatchedRevision(...args),
  withAddedUsage: (response: { calls: number }, earlier: { calls: number }) => ({
    ...response,
    calls: response.calls + earlier.calls,
  }),
}));

const {
  adjudicationForFollowUp,
  followUpRevisionPatches,
  maximumRevisionFollowUps,
  revisionFollowUpGroupSize,
  unansweredAcceptedFindingIds,
} = await import("./author-revision-follow-up.js");

type Input = Parameters<typeof followUpRevisionPatches>[0];
type Pending = NonNullable<Input["pendingAdjudication"]>;

function pending(accepted: number, rejected = 0): Pending {
  return {
    report: {},
    acceptedEffectOverrides: [],
    plan: {
      decisions: [
        ...Array.from({ length: accepted }, (_, index) => ({
          findingId: `f${index + 1}`,
          disposition: "accept",
        })),
        ...Array.from({ length: rejected }, (_, index) => ({
          findingId: `r${index + 1}`,
          disposition: "reject",
        })),
      ],
    },
  } as unknown as Pending;
}

const response = (calls = 1) => ({ calls }) as unknown as Input["first"]["response"];
const patched = (artifact: string, findingIds: string[], droppedEdits = 0) =>
  ({ ok: true, artifact, edits: [{ findingIds }], droppedEdits }) as never;

function run(carrier: Pending | undefined, askForPatch: Input["askForPatch"]) {
  return followUpRevisionPatches({
    pendingAdjudication: carrier,
    first: { response: response(), patched: patched("v1", ["f1"]) },
    askForPatch,
    patchInputs: {} as Input["patchInputs"],
  });
}

describe("follow-up revision patches", () => {
  beforeEach(() => {
    buildPatchedRevision.mockReset();
  });

  it("lists the accepted findings no edit names, in plan order", () => {
    expect(unansweredAcceptedFindingIds(pending(4, 2), [{ findingIds: ["f2"] }])).toEqual([
      "f1",
      "f3",
      "f4",
    ]);
  });

  it("narrows the adjudication to the asked findings", () => {
    const narrowed = adjudicationForFollowUp(pending(5), ["f2", "f4"]);
    expect(narrowed.plan.decisions.map(({ findingId }) => findingId)).toEqual(["f2", "f4"]);
  });

  it("asks again, a group at a time, against the draft the earlier patch made", async () => {
    const askForPatch = vi.fn<Input["askForPatch"]>(async () => response());
    buildPatchedRevision
      .mockReturnValueOnce(patched("v2", ["f2", "f3"], 1))
      .mockReturnValueOnce(patched("v3", ["f6"]));
    const followed = await run(pending(7), askForPatch);
    expect(askForPatch).toHaveBeenCalledTimes(2);
    const asked = askForPatch.mock.calls.map(([carrier, artifact]) => [
      carrier.plan.decisions.map(({ findingId }) => findingId),
      artifact,
    ]);
    expect(asked[0]).toEqual([["f2", "f3", "f4", "f5"], "v1"]);
    expect(asked[1]).toEqual([["f6", "f7"], "v2"]);
    expect(asked[0]?.[0]).toHaveLength(revisionFollowUpGroupSize);
    expect(buildPatchedRevision.mock.calls[1]?.[1]).toMatchObject({
      currentArtifact: "v2",
      acceptedFindingIds: ["f6", "f7"],
    });
    expect(followed).toMatchObject({ artifact: "v3", droppedEdits: 1, followUps: 2 });
    expect(followed.response).toMatchObject({ calls: 3 });
  });

  it("makes no request when every accepted finding is named or nothing was adjudicated", async () => {
    const askForPatch = vi.fn<Input["askForPatch"]>(async () => response());
    expect(await run(pending(1), askForPatch)).toMatchObject({ artifact: "v1", followUps: 0 });
    expect(await run(undefined, askForPatch)).toMatchObject({ artifact: "v1", followUps: 0 });
    expect(askForPatch).not.toHaveBeenCalled();
  });

  it("keeps the draft reached so far when a follow-up fails or cannot be used", async () => {
    const failing = vi.fn<Input["askForPatch"]>(async () => {
      throw new Error("over budget");
    });
    expect(await run(pending(3), failing)).toMatchObject({ artifact: "v1", followUps: 0 });

    buildPatchedRevision.mockReturnValueOnce({ ok: false, reason: "ungrounded-edit" });
    const unusable = await run(
      pending(3),
      vi.fn<Input["askForPatch"]>(async () => response()),
    );
    expect(unusable).toMatchObject({ artifact: "v1", followUps: 0 });
    expect(unusable.response).toMatchObject({ calls: 2 });
  });

  it("stops when a follow-up answers none of its findings, and at the call limit", async () => {
    buildPatchedRevision.mockReturnValueOnce(patched("v2", []));
    const idle = vi.fn<Input["askForPatch"]>(async () => response());
    expect(await run(pending(12), idle)).toMatchObject({ artifact: "v2", followUps: 1 });
    expect(idle).toHaveBeenCalledTimes(1);

    buildPatchedRevision.mockReset();
    buildPatchedRevision.mockImplementation((...args: unknown[]) => {
      const inputs = args[1] as { acceptedFindingIds: string[] };
      return patched("next", [inputs.acceptedFindingIds[0] as string]);
    });
    const busy = vi.fn<Input["askForPatch"]>(async () => response());
    await run(pending(40), busy);
    expect(busy).toHaveBeenCalledTimes(maximumRevisionFollowUps);
  });
});
