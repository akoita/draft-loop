import Fastify from "fastify";
import { describe, expect, it } from "vitest";

import { agentDecisionActor, createAgentDecisionLimit } from "./agent-decision-limit.js";

async function serve(perHour: number, clock: { at: number }) {
  const app = Fastify();
  app.decorateRequest("agentToken", undefined);
  const limit = createAgentDecisionLimit({ perHour, now: () => clock.at });
  app.addHook("onRequest", async (request) => {
    const id = request.headers["x-agent"];
    if (typeof id === "string") {
      request.agentToken = { id, workspaceId: "w", scopes: ["review:decide"] };
    }
  });
  app.put("/decide", async (request, reply) => {
    if (!limit.admit(request, reply)) return reply;
    return { actor: agentDecisionActor(request) ?? null };
  });
  return app;
}

describe("agent decision limit (#3410)", () => {
  it("names the agent as the actor and stops it past its hourly ceiling", async () => {
    const clock = { at: 0 };
    const app = await serve(2, clock);
    const decide = (agent?: string) =>
      app.inject({ method: "PUT", url: "/decide", headers: agent ? { "x-agent": agent } : {} });

    expect((await decide("dlat_a")).json()).toEqual({ actor: "agent:dlat_a" });
    expect((await decide("dlat_a")).statusCode).toBe(200);
    const refused = await decide("dlat_a");
    expect(refused.statusCode).toBe(429);
    expect(refused.json().error.code).toBe("rate_limited");
    // Another agent and the person themselves are not counted against it.
    expect((await decide("dlat_b")).statusCode).toBe(200);
    expect((await decide()).json()).toEqual({ actor: null });
    clock.at += 60 * 60_000;
    expect((await decide("dlat_a")).statusCode).toBe(200);
    await app.close();
  });
});
