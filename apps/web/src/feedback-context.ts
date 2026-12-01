import type { FeedbackPage } from "@draft-loop/client-core/feedback-context";

export * from "@draft-loop/client-core/feedback-context";

/** The current page's facts, in a browser. */
export function currentFeedbackPage(): FeedbackPage {
  return {
    pathname: window.location.pathname,
    hash: window.location.hash,
    entryScript: document.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null,
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    height: window.innerHeight,
    language: navigator.language,
    theme: document.documentElement.getAttribute("data-theme"),
  };
}
