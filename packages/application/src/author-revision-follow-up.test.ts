import { beforeEach, describe, expect, it, vi } from "vitest";

const buildPatchedRevision = vi.fn();
vi.mock("./author-targeted-revision.js", () => ({
  buildPatchedRevision: (...args: unknown[]) => buildPatchedRevision(...args),
  withAddedUsage: (
    response: { calls: number; cost: { estimatedUsd: number | null } },
    earlier: { calls: number; cost: { estimatedUsd: number | null } },
  ) => ({
    ...response,
    calls: response.calls + earlier.calls,
    cost: {
      estimatedUsd:
        response.cost.estimatedUsd === null || earlier.cost.estimatedUsd === null
          ? null
          : response.cost.estimatedUsd + earlier.cost.estimatedUsd,
    },
  }),
}));

const {
  adjudicatedFollowUpPlan,
  adjudicationForFollowUp,
  automaticFollowUpPlan,
  followUpRevisionPatches,
  maximumRevisionFollowUps,
  revisionFollowUpGroupSize,
  unansweredAcceptedFindingIds,
} = await import("./author-revision-follow-up.js");

type Input = Parameters<typeof followUpRevisionPatches>[0];
type Pending = Parameters<typeof adjudicatedFollowUpPlan>[0];
type Ask = Parameters<typeof adjudicatedFollowUpPlan>[2];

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

const response = (calls = 1, estimatedUsd: number | null = null) =>
  ({ calls, cost: { estimatedUsd } }) as unknown as Input["first"]["response"];
const patched = (artifact: string, findingIds: string[], droppedEdits = 0) =>
  ({ ok: true, artifact, edits: [{ findingIds }], droppedEdits }) as never;

function run(carrier: Pending, askForPatch: Ask) {
  const edits = [{ findingIds: ["f1"] }];
  return followUpRevisionPatches({
    plan: adjudicatedFollowUpPlan(carrier, edits, askForPatch),
    first: { response: response(), patched: patched("v1", ["f1"]) },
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
    const askForPatch = vi.fn<Ask>(async () => response());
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

  it("makes no request when every accepted finding is named", async () => {
    const askForPatch = vi.fn<Ask>(async () => response());
    expect(await run(pending(1), askForPatch)).toMatchObject({ artifact: "v1", followUps: 0 });
    expect(askForPatch).not.toHaveBeenCalled();
  });

  it("asks an automatic round again about every blocking finding, without finding ids", async () => {
    const findings = [
      { severity: "error", code: "a" },
      { severity: "warning", code: "w" },
      ...["b", "c", "d", "e"].map((code) => ({ severity: "error", code })),
    ];
    const ask = vi.fn(async (_group: readonly unknown[], _artifact: unknown) => response());
    buildPatchedRevision
      .mockReturnValueOnce(patched("v2", []))
      .mockReturnValueOnce(patched("v3", []));
    const followed = await followUpRevisionPatches({
      plan: automaticFollowUpPlan(findings, ask),
      first: { response: response(), patched: patched("v1", []) },
      patchInputs: {} as Input["patchInputs"],
    });
    expect(
      ask.mock.calls.map(([group]) => group.map((finding) => (finding as { code: string }).code)),
    ).toEqual([["a", "b", "c", "d"], ["e"]]);
    expect(buildPatchedRevision.mock.calls[0]?.[1]).toMatchObject({
      acceptedFindingIds: undefined,
    });
    expect(followed).toMatchObject({ artifact: "v3", followUps: 2 });
  });

  it("asks an automatic round again about warnings on facts, after its blocking findings", async () => {
    const findings = [
      { severity: "warning", code: "scope", category: "factuality" },
      { severity: "warning", code: "style", category: "quality" },
      { severity: "error", code: "left-out", category: "coverage" },
      { severity: "warning", code: "uncategorised" },
      { severity: "warning", code: "date", category: "factuality" },
    ];
    const ask = vi.fn(async (_group: readonly unknown[], _artifact: unknown) => response());
    buildPatchedRevision.mockReturnValueOnce(patched("v2", []));
    const followed = await followUpRevisionPatches({
      plan: automaticFollowUpPlan(findings, ask),
      first: { response: response(), patched: patched("v1", []) },
      patchInputs: {} as Input["patchInputs"],
    });
    expect(
      ask.mock.calls.map(([group]) => group.map((finding) => (finding as { code: string }).code)),
    ).toEqual([["left-out", "scope", "date"]]);
    expect(followed).toMatchObject({ artifact: "v2", followUps: 1 });
  });

  it("asks an automatic round again about wording warnings that name their line, last", async () => {
    const findings = [
      { severity: "warning", code: "editorial-fragment", category: "quality" },
      { severity: "warning", code: "editorial-project-name", category: "quality" },
      { severity: "warning", code: "repeated-fact" },
      { severity: "warning", code: "scope", category: "factuality" },
      { severity: "error", code: "left-out", category: "coverage" },
      { severity: "warning", code: "coverage-omitted-accomplishment", category: "coverage" },
    ];
    const ask = vi.fn(async (_group: readonly unknown[], _artifact: unknown) => response());
    buildPatchedRevision.mockReturnValueOnce(patched("v2", []));
    await followUpRevisionPatches({
      plan: automaticFollowUpPlan(findings, ask),
      first: { response: response(), patched: patched("v1", []) },
      patchInputs: {} as Input["patchInputs"],
    });
    expect(
      ask.mock.calls.map(([group]) => group.map((finding) => (finding as { code: string }).code)),
    ).toEqual([["left-out", "scope", "editorial-fragment", "repeated-fact"]]);
  });

  it("starts no follow-up that would eat the budget the critique needs", async () => {
    const ask = vi.fn<Ask>(async () => response(1, 0.1));
    buildPatchedRevision.mockImplementation(() => patched("next", ["f2"]));
    const followed = await followUpRevisionPatches({
      plan: adjudicatedFollowUpPlan(pending(20), [{ findingIds: ["f1"] }], ask),
      first: { response: response(1, 0.5), patched: patched("v1", ["f1"]) },
      patchInputs: {} as Input["patchInputs"],
      // 0.5 spent leaves 1.05; one follow-up leaves 0.95, under twice the first patch's 0.5.
      remainingCostUsd: 1.55,
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(followed.followUps).toBe(1);
  });

  it("keeps the draft reached so far when a follow-up fails or cannot be used", async () => {
    const failing = vi.fn<Ask>(async () => {
      throw new Error("over budget");
    });
    expect(await run(pending(3), failing)).toMatchObject({ artifact: "v1", followUps: 0 });

    buildPatchedRevision.mockReturnValueOnce({ ok: false, reason: "ungrounded-edit" });
    const unusable = await run(
      pending(3),
      vi.fn<Ask>(async () => response()),
    );
    expect(unusable).toMatchObject({ artifact: "v1", followUps: 0 });
    expect(unusable.response).toMatchObject({ calls: 2 });
  });

  it("stops when a follow-up answers none of its findings, and at the call limit", async () => {
    buildPatchedRevision.mockReturnValueOnce(patched("v2", []));
    const idle = vi.fn<Ask>(async () => response());
    expect(await run(pending(12), idle)).toMatchObject({ artifact: "v2", followUps: 1 });
    expect(idle).toHaveBeenCalledTimes(1);

    buildPatchedRevision.mockReset();
    buildPatchedRevision.mockImplementation((...args: unknown[]) => {
      const inputs = args[1] as { acceptedFindingIds: string[] };
      return patched("next", [inputs.acceptedFindingIds[0] as string]);
    });
    const busy = vi.fn<Ask>(async () => response());
    await run(pending(40), busy);
    expect(busy).toHaveBeenCalledTimes(maximumRevisionFollowUps);
  });
});
