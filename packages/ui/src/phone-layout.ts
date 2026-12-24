import { useLayoutEffect, useSyncExternalStore } from "react";

/** The width at and under which the shared screens switch to their phone layout. */
export const phoneLayoutQuery = "(max-width: 640px)";

/** The width at and under which the review's side panel follows the draft instead of beside it. */
export const stackedReviewQuery = "(max-width: 1024px)";

function mediaQuery(text: string): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(text);
}

function layoutQuery(text: string) {
  return {
    subscribe: (onChange: () => void): (() => void) => {
      const query = mediaQuery(text);
      if (query === null) return () => {};
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    matches: (): boolean => mediaQuery(text)?.matches ?? false,
  };
}

const phoneLayout = layoutQuery(phoneLayoutQuery);
const stackedReview = layoutQuery(stackedReviewQuery);

/**
 * True while the window is phone-sized, as the stylesheet's phone rules see it. False outside a
 * browser, so a server-rendered screen keeps the wide layout.
 */
export function usePhoneLayout(): boolean {
  return useSyncExternalStore(phoneLayout.subscribe, phoneLayout.matches, () => false);
}

/** True while the review shows one column, its panel under the draft. */
export function useStackedReview(): boolean {
  return useSyncExternalStore(stackedReview.subscribe, stackedReview.matches, () => false);
}

/**
 * Opens a stacked review at its top. One column scrolls with the window, which otherwise keeps
 * the offset of the page before it.
 */
export function useStackedReviewStartsAtTop(applicationKey: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: another application starts over.
  useLayoutEffect(() => {
    if (stackedReview.matches()) window.scrollTo({ top: 0 });
  }, [applicationKey]);
}
