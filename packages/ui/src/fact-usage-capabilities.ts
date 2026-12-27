/**
 * What the profile can do with usage levels. A host without them gets no usage controls.
 */
import type { FactUsageChangeView, FactUsageView } from "./fact-usage-contract.js";

export interface FactUsageCapabilities {
  readonly getFactUsage: (workspaceId: string) => Promise<FactUsageView>;
  /** Sets or clears one level; resolves with every level after the change. */
  readonly setFactUsage: (
    workspaceId: string,
    change: FactUsageChangeView,
  ) => Promise<FactUsageView>;
}
