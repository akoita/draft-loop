import { describe, expect, it, vi } from "vitest";

import {
  accomplishmentLedgerSystemPrompt,
  createProviderAccomplishmentLedgerExtractionPort,
} from "./accomplishment-ledger-extraction-port.js";
import type { WorkspaceConfig } from "./local.js";

describe("accomplishment ledger extraction port", () => {
  it("caches the subjects, facts and sources every subject's call repeats (#3626)", async () => {
    const seen: Record<string, unknown>[] = [];
    const create = vi.fn((params: Record<string, unknown>) => {
      seen.push(params);
      return {
        withResponse: async () => ({
          data: {
            content: [{ type: "text", text: '{"entries":[],"patterns":[]}' }],
            model: "claude-sonnet-5-5",
            stop_reason: "end_turn",
            usage: { input_tokens: 10, output_tokens: 5 },
          },
          request_id: null,
        }),
      } as never;
    });
    const port = createProviderAccomplishmentLedgerExtractionPort(
      {
        authorCompany: "anthropic",
        authorModel: "claude-sonnet-5-5",
        retry: { maxRetries: 0 },
      } as unknown as WorkspaceConfig,
      {
        allowProviderData: true,
        resolveCredential: async () => "synthetic-claude-key",
        providerClientFactories: { anthropic: () => ({ messages: { create } }) as never },
      },
    );

    await port.extract({
      operationId: "ledger-synthetic-1",
      subjects: [{ number: 1, label: "Engineer at Example" }],
      facts: [{ number: 1, subjectNumber: 1, category: "role", field: "title", value: "Engineer" }],
      sources: [{ number: 1, text: "Synthetic source text." }],
      subjectNumber: 1,
    });

    const params = seen[0] as {
      system: unknown;
      thinking: unknown;
      messages: { content: { text: string; cache_control?: unknown }[] }[];
    };
    expect(JSON.stringify(params.system)).toContain(accomplishmentLedgerSystemPrompt.slice(0, 40));
    const [stable, perCall] = params.messages[0]?.content ?? [];
    expect(stable?.cache_control).toEqual({ type: "ephemeral", ttl: "5m" });
    expect(JSON.parse(stable?.text ?? "{}")).toHaveProperty("sources");
    expect(JSON.parse(stable?.text ?? "{}")).not.toHaveProperty("subjectNumber");
    expect(JSON.parse(perCall?.text ?? "{}")).toEqual({ subjectNumber: 1 });
    expect(params.thinking).toEqual({ type: "between_tools" });
  });
});
