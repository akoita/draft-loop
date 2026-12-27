import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { plural, t } from "@lingui/core/macro";

/** What a career profile derivation's model calls used (#2815), as the API totals it. */
export type ProfileDerivationUsage = ApiSchemas["CareerProfileDerivationUsage"];

function formatUsd(usd: number): string {
  return usd > 0 && usd < 0.01 ? `$${usd.toFixed(3)}` : `$${usd.toFixed(2)}`;
}

/** One line for the profile page, such as "3 model calls, 52,400 tokens, about $0.08." */
export function profileDerivationUsageSummary(usage: ProfileDerivationUsage): string {
  const tokens = (usage.inputTokens + usage.outputTokens).toLocaleString();
  const calls = plural(usage.calls, { one: "# model call", other: "# model calls" });
  const failed =
    usage.failedCalls === 0
      ? ""
      : ` ${plural(usage.failedCalls, { one: "(# failed)", other: "(# failed)" })}`;
  return usage.estimatedUsd === null
    ? t`${calls}${failed}, ${tokens} tokens; the cost is unknown for this model.`
    : t`${calls}${failed}, ${tokens} tokens, about ${formatUsd(usage.estimatedUsd)}.`;
}
