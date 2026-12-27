import { describe, expect, it } from "vitest";

import { createFactSuggestions } from "./fact-suggestions-host.js";
import { hostOver } from "./host-test-support.js";

const workspaceId = "owner";
const profileId = "profile-1";
const stored = {
  schemaVersion: 1,
  id: "fsg_correct001",
  profileId,
  baseVersionId: "v1",
  change: { kind: "correct", value: "Staff engineer" },
  target: { factId: "fact-role", factKey: "fu1-role-0123456789abcdef" },
  quote: "I was promoted in March.",
  speaker: "candidate",
  origin: { kind: "review-edit", applicationId: "app-1", runId: "run-1", round: 1, blockId: "b" },
  dedupeKey: "fsk1-correct-0123456789abcdef",
  status: "pending",
  createdAt: "2026-11-19T10:00:00.000Z",
};

const profile = "/v1/workspaces/{workspaceId}/profiles/{profileId}";
const path = { workspaceId, profileId };

describe("suggested profile updates over HTTP", () => {
  it("lists pending suggestions with only what the card shows", async () => {
    const { client, call, calls } = hostOver({
      [`GET ${profile}/suggestions`]: () => ({ suggestions: [stored], pending: 1 }),
    });
    const suggestions = createFactSuggestions(client, call);
    expect(await suggestions.listFactSuggestions(workspaceId, profileId)).toEqual({
      workspaceId,
      profileId,
      pending: 1,
      suggestions: [
        {
          id: stored.id,
          profileId,
          change: stored.change,
          target: stored.target,
          quote: stored.quote,
          speaker: "candidate",
          origin: { kind: "review-edit", applicationId: "app-1", round: 1 },
          status: "pending",
          createdAt: stored.createdAt,
        },
      ],
    });
    expect(calls[0]?.input).toEqual({ path, query: { status: "pending", limit: 200 } });
  });

  it("accepts with an edit and rejects one", async () => {
    const applied = {
      applied: [stored.id],
      stale: [],
      profile: { version: 2, status: "reviewed" },
    };
    const { client, call, calls } = hostOver({
      [`POST ${profile}/suggestions/accept`]: () => applied,
      [`POST ${profile}/suggestions/{suggestionId}/reject`]: () => null,
    });
    const suggestions = createFactSuggestions(client, call);
    const items = [
      { id: stored.id, edit: { kind: "correct", value: "Principal engineer" } as const },
    ];
    expect(await suggestions.acceptFactSuggestions(workspaceId, profileId, items)).toEqual(applied);
    await suggestions.rejectFactSuggestion(workspaceId, profileId, stored.id);
    expect(calls.map(({ input }) => input)).toEqual([
      { path, body: { items } },
      { path: { ...path, suggestionId: stored.id } },
    ]);
  });

  it("asks for project names and files the one the person types", async () => {
    const { client, call, calls } = hostOver({
      [`POST ${profile}/project-names`]: () => ({
        unnamedProjects: 2,
        suggested: 1,
        alreadySuggested: 0,
        costUsd: 0.01,
      }),
      [`POST ${profile}/project-names/answers`]: () => ({ suggestionId: stored.id }),
    });
    const suggestions = createFactSuggestions(client, call);
    expect(await suggestions.suggestProjectNames?.(workspaceId, profileId)).toEqual({
      unnamedProjects: 2,
      suggested: 1,
      alreadySuggested: 0,
    });
    expect(
      await suggestions.answerProjectName?.(workspaceId, profileId, "s-harbour", "Harbour"),
    ).toEqual({ suggestionId: stored.id });
    expect(calls[1]?.input).toEqual({ path, body: { subjectId: "s-harbour", name: "Harbour" } });
  });
});
