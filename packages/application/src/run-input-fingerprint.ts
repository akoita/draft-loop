import { createHash } from "node:crypto";

import type { ContextSnapshot, ModelSelection } from "@draft-loop/domain";
import type { ExecutionRecord } from "@draft-loop/orchestrator";
import type { RunRecordInputFingerprint } from "@draft-loop/schemas/run-record";

/*
 * A content-free fingerprint of what a run's model calls were given (#3827). Two runs of one
 * application can write very different drafts from inputs that look the same. The fingerprint
 * names each part of the run's context by a short hash, states the model settings the run was
 * configured with, and lists each call's size, so two runs are compared part by part without
 * reading either one's material. It is computed from what the run already recorded.
 */

/** The members that differ on every run and say nothing about its inputs. */
const runOwnMembers = new Set(["id", "createdAt"]);

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, member]) => member !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, member]) => [key, stable(member)]),
  );
}

/** Twelve hex characters of the value's hash, the same for the same content in any key order. */
export function fingerprint(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(stable(value)) ?? "", "utf8")
    .digest("hex")
    .slice(0, 12);
}

function modelSettings(selection: ModelSelection): RunRecordInputFingerprint["models"]["author"] {
  const runtime = selection.profile?.runtime;
  return {
    modelId: selection.modelId,
    promptTemplateVersion: selection.promptTemplateVersion,
    ...(selection.profile === undefined
      ? {}
      : { profileId: selection.profile.id, profileVersion: selection.profile.version }),
    ...(runtime === undefined
      ? {}
      : {
          effort: runtime.effort,
          thinking: runtime.thinking.mode,
          maxOutputTokens: runtime.maxOutputTokens,
        }),
  };
}

/** The fingerprint of a run's recorded context and of each call in its history. */
export function runInputFingerprint(
  context: ContextSnapshot | undefined,
  history: readonly ExecutionRecord[],
): RunRecordInputFingerprint | undefined {
  if (context === undefined) return undefined;
  return {
    context: Object.fromEntries(
      Object.entries(context)
        .filter(([name, member]) => !runOwnMembers.has(name) && member !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([name, member]) => [name, fingerprint(member)]),
    ),
    models: {
      author: modelSettings(context.modelConfiguration.author),
      critic: modelSettings(context.modelConfiguration.critic),
    },
    calls: history.map((record) => ({
      round: record.round,
      step: record.step,
      status: record.status,
      ...(record.attempt === undefined ? {} : { attempt: record.attempt }),
      inputTokens: record.inputTokens,
      outputTokens: record.outputTokens,
      ...(record.cachedInputTokens === undefined
        ? {}
        : { cachedInputTokens: record.cachedInputTokens }),
      ...(record.retrievedEvidence === undefined
        ? {}
        : {
            evidenceChunks: record.retrievedEvidence.length,
            evidence: fingerprint(
              record.retrievedEvidence.map(({ sourceId, lineStart, lineEnd }) => [
                sourceId,
                lineStart,
                lineEnd,
              ]),
            ),
          }),
    })),
  };
}
