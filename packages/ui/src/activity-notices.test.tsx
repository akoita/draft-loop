import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  normalizeWorkspaceActivityReadResult,
  validateWorkspaceActivityReadInput,
  type WorkspaceActivityEvent,
} from "./activity-feed-contract.js";
import { ActivityNotices } from "./activity-notices.js";
import {
  activityNotices,
  activityTouchesRun,
  maxActivityNotices,
  noticesToShow,
  withNotices,
} from "./activity-notices-model.js";

const event = (overrides: Partial<WorkspaceActivityEvent>): WorkspaceActivityEvent => ({
  sequence: 1,
  kind: "run_started",
  actor: { kind: "agent", clientId: "https://chatgpt.com/connector" },
  runId: "run-1",
  applicationId: "app-1",
  createdAt: "2026-12-06T22:00:00.000Z",
  ...overrides,
});

const lookups = {
  applicationName: (id: string) => (id === "app-1" ? "PayFit · Senior AI Engineer" : null),
  applicationOfRun: (runId: string) => (runId === "run-2" ? "app-1" : null),
};

describe("activity notices (#3560)", () => {
  it("names the agent and the application of a started run", () => {
    const [notice] = activityNotices([event({})], lookups);
    expect(notice).toMatchObject({
      tone: "agent",
      title: "ChatGPT started a CV run",
      detail: "PayFit · Senior AI Engineer",
      runId: "run-1",
      applicationId: "app-1",
    });
  });

  it("counts many decisions on one run as one notice", () => {
    const decided = [1, 2, 3].map((sequence) =>
      event({ sequence, kind: "findings_decided", applicationId: null, runId: "run-2" }),
    );
    const notices = activityNotices(decided, lookups);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.title).toBe("ChatGPT decided 3 findings");
    // The run's application comes from the screen when the event does not name it.
    expect(notices[0]?.applicationId).toBe("app-1");
  });

  it("tells the person when a run waits for them or will not recover", () => {
    const service = { kind: "service" } as const;
    const [ready, failed, budget] = activityNotices(
      [
        event({ kind: "run_awaiting_approval", actor: service }),
        event({ kind: "run_failed", actor: service, runId: "run-3", applicationId: null }),
        event({ kind: "run_stopped", actor: service, runId: "run-4", applicationId: null }),
      ],
      lookups,
    );
    expect(ready).toMatchObject({ tone: "ready", title: "A CV is ready for your review" });
    expect(ready?.detail).toBe(
      "PayFit · Senior AI Engineer. Your turn: review the findings, then approve.",
    );
    expect(failed).toMatchObject({ tone: "problem", title: "A CV run stopped on an error" });
    expect(failed?.detail).toBe("It will not recover on its own. Open it to see why.");
    expect(budget).toMatchObject({ tone: "problem", title: "A CV run reached its budget" });
  });

  it("names a token without an assistant as an agent", () => {
    const [notice] = activityNotices(
      [event({ kind: "application_added", actor: { kind: "agent", clientId: null }, runId: null })],
      lookups,
    );
    expect(notice?.title).toBe("An agent added a job");
  });

  it("reloads the open review only for a change to its run", () => {
    expect(activityTouchesRun([event({ kind: "draft_edited" })], "run-1")).toBe(true);
    expect(activityTouchesRun([event({ kind: "draft_edited" })], "run-9")).toBe(false);
    expect(activityTouchesRun([event({ kind: "run_started" })], "run-1")).toBe(false);
    expect(activityTouchesRun([event({ kind: "draft_edited" })], null)).toBe(false);
  });

  it("reloads the open review when its application gets a new run from anyone (#3776)", () => {
    const person = { kind: "person" } as const;
    const started = event({ kind: "run_started", runId: "run-14", actor: person });
    expect(activityTouchesRun([started], "run-12", "app-1")).toBe(true);
    expect(activityTouchesRun([event({ runId: "run-14" })], "run-12", "app-1")).toBe(true);
    expect(activityTouchesRun([started], "run-12", "app-2")).toBe(false);
    expect(activityTouchesRun([started], "run-14", "app-1")).toBe(false);
    expect(activityTouchesRun([started], null, null)).toBe(false);
    // The person's own other changes never reload a tab under its own edits.
    expect(activityTouchesRun([event({ kind: "draft_edited", actor: person })], "run-1")).toBe(
      false,
    );
  });

  it("gives no notice for the person's own changes from another tab (#3776)", () => {
    const person = { kind: "person" } as const;
    expect(
      activityNotices(
        [event({ actor: person }), event({ kind: "findings_decided", actor: person })],
        lookups,
      ),
    ).toEqual([]);
  });

  it("shows no notice about the review that is on screen", () => {
    const notices = activityNotices(
      [
        event({ kind: "run_awaiting_approval", actor: { kind: "service" } }),
        event({ kind: "run_awaiting_approval", actor: { kind: "service" }, runId: "run-2" }),
      ],
      lookups,
    );
    expect(noticesToShow(notices, "run-1").map(({ runId }) => runId)).toEqual(["run-2"]);
    expect(noticesToShow(notices, null)).toHaveLength(2);
  });

  it("shows the newest first and keeps a few", () => {
    const many = Array.from({ length: maxActivityNotices + 2 }, (_, index) =>
      activityNotices([event({ sequence: index, runId: `run-${index}` })], lookups),
    ).flat();
    const shown = withNotices([], many);
    expect(shown).toHaveLength(maxActivityNotices);
    expect(shown[0]?.runId).toBe(`run-${maxActivityNotices + 1}`);
  });

  it("renders a named region with open and dismiss actions", () => {
    const notices = activityNotices([event({})], lookups);
    const html = renderToStaticMarkup(
      <ActivityNotices notices={notices} onOpen={() => undefined} onDismiss={() => undefined} />,
    );
    expect(html).toContain('aria-label="Notifications"');
    expect(html).toContain("ChatGPT started a CV run");
    expect(html).toContain(">Open<");
    expect(html).toContain(">Dismiss<");
    expect(html).toContain('aria-live="polite"');
    expect(
      renderToStaticMarkup(<ActivityNotices notices={[]} onDismiss={() => undefined} />),
    ).not.toContain("Notifications");
  });
});

describe("activity feed contract (#3560)", () => {
  it("checks the read input and keeps only known events", () => {
    expect(validateWorkspaceActivityReadInput({ workspaceId: "w-1", after: null })).toEqual({
      workspaceId: "w-1",
      after: null,
    });
    expect(validateWorkspaceActivityReadInput({ workspaceId: "w-1", after: -1 })).toBeUndefined();
    expect(validateWorkspaceActivityReadInput({ workspaceId: "w 1", after: 0 })).toBeUndefined();
    const result = normalizeWorkspaceActivityReadResult({
      cursor: 4,
      events: [
        event({}),
        { ...event({}), kind: "future_kind" },
        { nonsense: true },
        event({ sequence: 2, actor: { kind: "person" } }),
        { ...event({ sequence: 3 }), actor: { kind: "someone" } },
      ],
    });
    expect(result?.cursor).toBe(4);
    expect(result?.events).toEqual([event({}), event({ sequence: 2, actor: { kind: "person" } })]);
    expect(normalizeWorkspaceActivityReadResult({ events: [] })).toBeUndefined();
  });
});
