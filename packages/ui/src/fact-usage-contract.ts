/**
 * Bridge contract for where each career fact may be used (#2259): on a CV, only in interview, or
 * never. Levels cross the bridge by section (fact category) and by fact usage key, never as fact
 * text. Hosts without them leave these capabilities out, and the profile then shows no usage
 * controls.
 */

import type { CanonicalCandidateProfileFactCategory } from "@draft-loop/domain";
import type { FactUsageLevel } from "@draft-loop/domain/fact-usage";

export interface FactUsageView {
  readonly sections: Readonly<
    Partial<Record<CanonicalCandidateProfileFactCategory, FactUsageLevel>>
  >;
  readonly facts: Readonly<Record<string, FactUsageLevel>>;
}

export type FactUsageChangeView =
  | {
      readonly kind: "section";
      readonly category: CanonicalCandidateProfileFactCategory;
      readonly level: FactUsageLevel | null;
    }
  | { readonly kind: "fact"; readonly key: string; readonly level: FactUsageLevel | null };

export interface FactUsageGetInput {
  readonly workspaceId: string;
}

export interface FactUsageSetInput {
  readonly workspaceId: string;
  readonly change: FactUsageChangeView;
}

export interface FactUsageResult {
  readonly workspaceId: string;
  readonly usage: FactUsageView;
}
