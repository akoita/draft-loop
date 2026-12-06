import { useCallback, useEffect, useState } from "react";

import type { ActivityNotice } from "./activity-notices-model.js";

/**
 * Browser notifications for workspace activity (#3561): when the person turned them on and the
 * tab is hidden or the window is not focused, each new notice also goes to the operating system
 * through the browser's Notification API. The choice is kept in this browser only, off by default,
 * and the browser's own permission prompt appears only when the person turns it on.
 */

/** `localStorage` key holding "on" once the person turned browser notifications on. */
export const browserNoticesStorageKey = "redakloop.activity-browser-notices";

/** Fired on `window` when the choice changes, so the screen and Settings agree in one tab. */
const changeEvent = "redakloop-browser-notices";

type NotificationApi = {
  readonly permission: NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  new (title: string, options?: NotificationOptions): Notification;
};

function notificationApi(): NotificationApi | undefined {
  const api = (globalThis as { Notification?: NotificationApi }).Notification;
  return typeof api === "function" ? api : undefined;
}

function storage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined {
  try {
    return typeof globalThis.localStorage === "undefined" ? undefined : globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export type BrowserNoticesState = "unsupported" | "off" | "on" | "blocked";

/** Where the choice stands: on only when stored and still allowed by the browser. */
export function browserNoticesState(
  api: Pick<NotificationApi, "permission"> | undefined = notificationApi(),
  stored: Pick<Storage, "getItem"> | undefined = storage(),
): BrowserNoticesState {
  if (api === undefined) return "unsupported";
  if (api.permission === "denied") return "blocked";
  return api.permission === "granted" && stored?.getItem(browserNoticesStorageKey) === "on"
    ? "on"
    : "off";
}

/**
 * Turns browser notifications on or off. Turning on asks the browser's permission first and
 * resolves with the state it reached, `blocked` when the person or the browser refused.
 */
export async function setBrowserNotices(enabled: boolean): Promise<BrowserNoticesState> {
  const api = notificationApi();
  const stored = storage();
  if (!enabled) {
    stored?.removeItem(browserNoticesStorageKey);
  } else if (api !== undefined) {
    const permission =
      api.permission === "granted"
        ? "granted"
        : await api.requestPermission().catch(() => "denied");
    if (permission === "granted") stored?.setItem(browserNoticesStorageKey, "on");
  }
  globalThis.dispatchEvent?.(new Event(changeEvent));
  return browserNoticesState(api, stored);
}

/** The current state, kept in step with a change made elsewhere in the tab. */
export function useBrowserNotices(): readonly [
  BrowserNoticesState,
  (enabled: boolean) => Promise<BrowserNoticesState>,
] {
  const [state, setState] = useState<BrowserNoticesState>(() => browserNoticesState());
  useEffect(() => {
    const update = () => setState(browserNoticesState());
    window.addEventListener(changeEvent, update);
    window.addEventListener("focus", update);
    return () => {
      window.removeEventListener(changeEvent, update);
      window.removeEventListener("focus", update);
    };
  }, []);
  const set = useCallback(async (enabled: boolean) => {
    const next = await setBrowserNotices(enabled);
    setState(next);
    return next;
  }, []);
  return [state, set];
}

/** Whether the person would miss a notice on screen: the tab is hidden or the window unfocused. */
export function pageOutOfSight(): boolean {
  return document.visibilityState === "hidden" || !document.hasFocus();
}

/**
 * Sends each notice to the operating system. A click brings the tab forward and opens the
 * notice's run, as the notice's own button does. Never throws: a browser that refuses is ignored.
 */
export function sendBrowserNotices(
  notices: readonly ActivityNotice[],
  onOpen: (notice: ActivityNotice) => void,
): void {
  const api = notificationApi();
  if (api === undefined || browserNoticesState(api) !== "on") return;
  for (const notice of notices) {
    try {
      const sent = new api(notice.title, {
        ...(notice.detail === null ? {} : { body: notice.detail }),
        tag: notice.key,
      });
      sent.onclick = () => {
        window.focus();
        onOpen(notice);
        sent.close();
      };
    } catch {
      // Some browsers allow notifications only from a service worker; the notice on screen stays.
    }
  }
}
