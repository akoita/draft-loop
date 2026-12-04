import type { FastifyReply, FastifyRequest } from "fastify";

import { apiError } from "./errors.js";

/**
 * A ceiling on the review decisions one agent records (#3410): a person deciding a review asks
 * for tens of decisions, not thousands, so a runaway assistant stops here. Counted per token or
 * assistant connection in a sliding hour, in this process only; the API's own rate limit still
 * applies to every call.
 */
export const agentDecisionsPerHour = 200;
const hourMs = 60 * 60_000;

export interface AgentDecisionLimit {
  /** Answers 429 and returns false once the agent passed its ceiling; true otherwise. */
  admit(request: FastifyRequest, reply: FastifyReply): boolean;
}

/** Who recorded a decision, as the decision log keeps it: the assistant's client or the token. */
export function agentDecisionActor(request: FastifyRequest): `agent:${string}` | undefined {
  const agent = request.agentToken;
  return agent === undefined ? undefined : `agent:${agent.clientId ?? agent.id}`;
}

export function createAgentDecisionLimit(
  options: { readonly perHour?: number; readonly now?: () => number } = {},
): AgentDecisionLimit {
  const perHour = options.perHour ?? agentDecisionsPerHour;
  const now = options.now ?? Date.now;
  const recent = new Map<string, number[]>();
  return {
    admit(request, reply) {
      const agent = request.agentToken;
      if (agent === undefined) return true;
      const key = `${agent.clientId ?? ""}\n${agent.id}`;
      const at = now();
      const kept = (recent.get(key) ?? []).filter((time) => at - time < hourMs);
      if (kept.length >= perHour) {
        recent.set(key, kept);
        const wait = Math.max(1, Math.ceil((kept[0] ?? at) + hourMs - at) / 1000);
        request.log.warn(
          { event: "rate_limited", scope: "agent_decisions" },
          "agent decisions limited",
        );
        reply
          .code(429)
          .header("retry-after", String(Math.ceil(wait)))
          .send(
            apiError(
              "rate_limited",
              `An agent records at most ${perHour} review decisions an hour; retry later or decide in Redakloop.`,
            ),
          );
        return false;
      }
      kept.push(at);
      recent.set(key, kept);
      return true;
    },
  };
}
