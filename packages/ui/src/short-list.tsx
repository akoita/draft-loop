import { t } from "@lingui/core/macro";
import { type ReactNode, useState } from "react";

/** How many rows a long list shows before the person asks for all of them. */
export const shortListLimit = 5;

/** The rows shown at first. One row over the limit shows too: a button would take its place. */
export function shortListOf<T>(items: readonly T[], limit: number = shortListLimit): readonly T[] {
  return items.length <= limit + 1 ? items : items.slice(0, limit);
}

/**
 * Keeps a long list short: its first rows, and the button that shows all of them or fewer again.
 * The button is null while the whole list fits.
 */
export function useShortList<T>(
  items: readonly T[],
  limit: number = shortListLimit,
): { readonly shown: readonly T[]; readonly toggle: ReactNode } {
  const [all, setAll] = useState(false);
  const short = shortListOf(items, limit);
  if (short.length === items.length) return { shown: items, toggle: null };
  return {
    shown: all ? items : short,
    toggle: (
      <button
        type="button"
        className="button button-quiet short-list-toggle"
        aria-expanded={all}
        onClick={() => setAll(!all)}
      >
        {all ? t`Show fewer` : t`Show all ${items.length}`}
      </button>
    ),
  };
}
