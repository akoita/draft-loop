import type { JsonValue, PromptCacheLayout } from "./index.js";

/**
 * The stable members of a cached request's input, as the parts that each end at a cache
 * breakpoint: the members the person's other runs share, when the layout names some, then the ones
 * only this run repeats.
 */
export function stableInputParts(
  input: { readonly [key: string]: JsonValue },
  {
    stableInputMembers,
    sharedInputMembers = 0,
  }: Pick<PromptCacheLayout, "stableInputMembers" | "sharedInputMembers">,
): readonly { readonly [key: string]: JsonValue }[] {
  const stable = Object.entries(input).slice(0, stableInputMembers);
  const splits = sharedInputMembers >= 1 && sharedInputMembers < stable.length;
  return splits
    ? [
        Object.fromEntries(stable.slice(0, sharedInputMembers)),
        Object.fromEntries(stable.slice(sharedInputMembers)),
      ]
    : [Object.fromEntries(stable)];
}
